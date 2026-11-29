import type { AdapterContext, MemoryStore } from "@althius/adapter-kit";
import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import type { CompanyListNode, CompanyProfile, CompanyProfileItem } from "@althius/contracts";
import {
  COMPANY_LIST_NODES,
  COMPANY_PROFILE_PATH,
  canEditSpaceMemoryPath,
  emptyCompanyProfile,
  isPrimaryBot,
  onboardingProgress,
  parseCompanyProfile,
  writeCompanyProfile,
} from "@althius/contracts";
import { onboardingBriefing } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { completeOnboardingStepIfCurrent, isOwnerRole } from "@althius/db";

/** `ideal_companies` is rebuilt from the won accounts, so a bot never writes it. */
const NODES = [
  "website",
  "sector",
  ...COMPANY_LIST_NODES.filter((node) => node !== "ideal_companies"),
] as const;
const MAX_ITEMS = 8;
const MAX_TEXT = 300;
const MAX_LABEL = 30;

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

function itemsOf(value: unknown): CompanyProfileItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const itemText = text((entry as { text?: unknown } | null)?.text, MAX_TEXT);
    if (!itemText) return [];
    const label = text((entry as { label?: unknown }).label, MAX_LABEL);
    return [label ? { label, text: itemText } : { text: itemText }];
  });
}

const keyOf = (item: CompanyProfileItem) => `${item.label ?? ""}|${item.text}`.toLowerCase();

/**
 * Writes what the person just confirmed in the onboarding into the company profile, `vault/company.md`. Bots may not
 * overwrite the vault, so this is the one way in: the main bot only, for a space owner or admin, one node at a time,
 * and never over a document that changed since it was read.
 */
export async function companyProfileSet(input: {
  memory: Pick<MemoryStore, "read" | "commit">;
  prisma: Pick<PrismaClient, "spaceMember"> & Partial<Pick<PrismaClient, "onboardingProgress">>;
  context: AdapterContext;
  spaceId: string;
  userId: string;
  bot: { spawnKey?: string | null };
  runId: string;
  threadId: string;
  args: Record<string, unknown>;
}) {
  if (!isPrimaryBot(input.bot)) return { error: "Only the main bot sets up the company profile." };
  const member = await input.prisma.spaceMember.findFirst({
    where: { spaceId: input.spaceId, userId: input.userId },
    select: { role: true, member: { select: { role: true } } },
  });
  const role = member?.role;
  const isOwner =
    (role && isOwnerRole(role)) || (member?.member?.role && isOwnerRole(member.member.role));
  if (
    !isOwner ||
    !canEditSpaceMemoryPath(
      COMPANY_PROFILE_PATH,
      (role as "owner" | "admin" | "member") ?? "member",
    )
  ) {
    return { error: "Only space owners and admins can edit the company profile." };
  }

  const node = String(input.args.node ?? "");
  if (!(NODES as readonly string[]).includes(node)) {
    return { error: `node is one of ${NODES.join(", ")}.` };
  }
  const single = node === "website" || node === "sector";
  const value = single ? text(input.args.value, MAX_TEXT) : undefined;
  const items = single ? [] : itemsOf(input.args.items).slice(0, MAX_ITEMS);
  if (single && !value) return { error: "value is required for website and sector." };
  if (!single && items.length === 0) return { error: "items needs at least one item with a text." };

  const snapshot = await input.memory.read(
    { scope: "user", path: COMPANY_PROFILE_PATH },
    input.context,
  );
  const current = snapshot.documents[0];
  const profile: CompanyProfile = current
    ? parseCompanyProfile(current.content)
    : emptyCompanyProfile();
  if (node === "website") profile.website = value as string;
  else if (node === "sector") profile.sector = value as string;
  else {
    const listNode = node as CompanyListNode;
    const kept = input.args.mode === "replace" ? [] : profile.nodes[listNode];
    const seen = new Set(kept.map(keyOf));
    profile.nodes[listNode] = [
      ...kept,
      ...items.filter((item) => !seen.has(keyOf(item)) && seen.add(keyOf(item))),
    ];
  }

  try {
    await input.memory.commit(
      {
        scope: "user",
        path: COMPANY_PROFILE_PATH,
        content: writeCompanyProfile(current?.content ?? "", profile),
        expectedRevision: current?.revision ?? 0,
        sourceRunId: input.runId,
        sourceThreadId: input.threadId,
      },
      input.context,
    );
  } catch (error) {
    if (error instanceof Error && error.message === MEMORY_REVISION_CONFLICT_ERROR) {
      return { error: MEMORY_REVISION_CONFLICT_ERROR };
    }
    throw error;
  }
  const progress = onboardingProgress(profile);
  // What the person just gave can finish the step of the guided onboarding they are on.
  if (input.prisma.onboardingProgress && (node === "website" || progress.percent >= 100)) {
    await completeOnboardingStepIfCurrent(
      input.prisma as Pick<PrismaClient, "onboardingProgress">,
      {
        spaceId: input.spaceId,
        userId: input.userId,
        step: node === "website" ? "site" : "icp",
      },
    ).catch(() => undefined);
  }
  return {
    ok: true,
    percent: progress.percent,
    missing: progress.missing.map(({ node: missing, have, need }) => ({
      node: missing,
      have,
      need,
    })),
  };
}

/**
 * What the main bot is told while the company profile is not complete: where it stands and how to go on. Nothing for
 * the other bots, and nothing once the profile is whole.
 */
export async function onboardingContextOf(input: {
  memory: Pick<MemoryStore, "read">;
  bot: { spawnKey?: string | null };
  context: AdapterContext;
  prisma?: Pick<PrismaClient, "spaceMember"> | undefined;
}): Promise<string | undefined> {
  if (!isPrimaryBot(input.bot)) return undefined;
  if (input.prisma) {
    const member = await input.prisma.spaceMember.findFirst({
      where: { spaceId: input.context.spaceId, userId: input.context.userId },
      select: { role: true, member: { select: { role: true } } },
    });
    const isOwner =
      (member?.role && isOwnerRole(member.role)) ||
      (member?.member?.role && isOwnerRole(member.member.role));
    if (!isOwner) return undefined;
  }
  const snapshot = await input.memory.read(
    { scope: "user", path: COMPANY_PROFILE_PATH },
    input.context,
  );
  const document = snapshot.documents[0];
  const profile = document ? parseCompanyProfile(document.content) : emptyCompanyProfile();
  if (onboardingProgress(profile).percent >= 100) return undefined;
  return [
    "<onboarding>",
    "Conduza o onboarding quando a pessoa pedir para iniciar ou continuar, ou aceitar a sua oferta. Em qualquer outro assunto, atenda o que foi pedido normalmente. Grave com `company_profile_set` só o que a pessoa confirmou.",
    "Se for a primeira conversa e o perfil ainda estiver vazio, ofereça começar o onboarding uma vez, depois de atender o pedido, com `ask_user` (por exemplo: Começar agora / Depois). Se a pessoa disser depois, não ofereça de novo.",
    "",
    onboardingBriefing(profile),
    "</onboarding>",
  ].join("\n");
}
