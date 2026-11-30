import type { AdapterContext, MemoryStore } from "@althius/adapter-kit";
import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import type { CompanyListNode, CompanyProfile, CompanyProfileItem } from "@althius/contracts";
import {
  COMPANY_LIST_NODES,
  COMPANY_PROFILE_PATH,
  canEditSpaceMemoryPath,
  emptyCompanyProfile,
  isPrimaryBot,
  nextOnboardingStep,
  onboardingProgress,
  parseCompanyProfile,
  writeCompanyProfile,
} from "@althius/contracts";
import { onboardingBriefing, onboardingStepBriefing } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { finishOnboardingStep, getOnboardingProgress, isOwnerRole } from "@althius/db";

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
  let next: { step: string; instructions: string } | undefined;
  if (input.prisma.onboardingProgress && (node === "website" || progress.percent >= 100)) {
    const finished = await finishCurrentStep(
      input.prisma as unknown as OnboardingDb,
      { spaceId: input.spaceId, userId: input.userId },
      node === "website" ? "site" : "icp",
      "done",
    ).catch(() => undefined);
    if (finished?.next) next = finished.next;
  }
  return {
    ok: true,
    ...(next ? { nextStep: next } : {}),
    percent: progress.percent,
    missing: progress.missing.map(({ node: missing, have, need }) => ({
      node: missing,
      have,
      need,
    })),
  };
}

/**
 * While the person is in the site or the profile step, what they write is the answer to the question just asked, not a
 * new request. Without this the bot treated a typed address as a task and asked what to do with it.
 */
const ONBOARDING_ANSWER_RULES: Record<"site" | "icp", string[]> = {
  site: [
    "Você está no passo do site do onboarding. A próxima mensagem da pessoa responde à sua pergunta do site; não é um pedido novo.",
    "Se ela escrever um endereço (com ou sem http), esse é o site: grave com `company_profile_set` (node website), leia a página inicial UMA vez com `web_fetch` e diga em até três frases o que entendeu (o que a empresa vende e para quem), pedindo confirmação.",
    "Se a página não abrir, use `web_search` com o nome ou o domínio da empresa para entender o que ela faz e siga em frente; nunca peça à pessoa um link nem uma captura de tela. NUNCA pergunte o que ela quer que você faça com o endereço, nem ofereça revisar, resumir ou melhorar o site, e não faça auditoria nem use o navegador: o objetivo é só entender a empresa, rápido.",
    'Se disser que não tem site, chame `onboarding_step` com step "site" e result "skipped" e siga para o produto.',
  ],
  icp: [
    "Você está no passo do perfil do onboarding. Cada mensagem da pessoa responde à pergunta que você acabou de fazer; não é um pedido novo.",
    "Grave com `company_profile_set` o que ela confirmou, devolva em uma frase curta e faça a próxima pergunta, uma por vez. Sem listas de perguntas, sem auditorias e sem tarefas longas.",
  ],
};

type OnboardingDb = Pick<PrismaClient, "onboardingProgress" | "space" | "platformCreditEntry">;

/**
 * Finishes the step the person is on, when it is the one named, and answers the step that follows with what to do in
 * it. Anything else changes nothing.
 */
async function finishCurrentStep(
  prisma: OnboardingDb,
  ids: { spaceId: string; userId: string },
  step: string,
  result: "done" | "skipped",
): Promise<{ next?: { step: string; instructions: string } } | undefined> {
  const progress = await getOnboardingProgress(prisma, ids.spaceId, ids.userId);
  if (!progress || progress.status !== "active" || progress.current !== step) return undefined;
  const following = nextOnboardingStep(progress.track, step);
  await finishOnboardingStep(prisma, { ...ids, step, result, next: following });
  const instructions = onboardingStepBriefing(following);
  return following && instructions ? { next: { step: following, instructions } } : {};
}

/**
 * Closes the step the person is on when something other than the Orbe's own turn finishes it, such as the search of
 * the first companies ending in the background. Does nothing for a bot that is not the main one or a step that is not
 * the current one, and returns whether it moved the onboarding on.
 */
export async function advanceOnboardingStep(input: {
  prisma: Partial<OnboardingDb>;
  bot: { spawnKey?: string | null };
  spaceId: string;
  userId: string;
  step: string;
}): Promise<boolean> {
  if (!isPrimaryBot(input.bot) || !input.prisma.onboardingProgress) return false;
  const finished = await finishCurrentStep(
    input.prisma as OnboardingDb,
    { spaceId: input.spaceId, userId: input.userId },
    input.step,
    "done",
  ).catch(() => undefined);
  return finished !== undefined;
}

/**
 * While the owner is in the discovery step, the Orbe waits for the search of the first companies inside its own turn, so
 * it shows them and goes on to the next step without the person asking. Returns nothing when the person is not in that
 * step (the search then runs as for any bot), `answered: false` when the wait ended first (the chat shows the companies
 * when the search ends), and otherwise the chat's own message with the companies and the step that follows.
 */
export async function awaitOnboardingSearch(input: {
  prisma: Partial<OnboardingDb> & Pick<PrismaClient, "message">;
  bot: { spawnKey?: string | null };
  spaceId: string;
  userId: string;
  threadId: string;
  /** The search's own answer in the thread: its message carries this nonce. */
  clientNonce: string;
  signal: AbortSignal;
  timeoutMs?: number;
  intervalMs?: number;
}): Promise<
  { answered: boolean; text?: string; next?: { step: string; instructions: string } } | undefined
> {
  if (!isPrimaryBot(input.bot) || !input.prisma.onboardingProgress) return undefined;
  const before = await getOnboardingProgress(
    input.prisma as OnboardingDb,
    input.spaceId,
    input.userId,
  ).catch(() => null);
  if (before?.status !== "active" || before.current !== "discovery") return undefined;
  const deadline = Date.now() + (input.timeoutMs ?? 150_000);
  const interval = input.intervalMs ?? 2_000;
  while (Date.now() < deadline && !input.signal.aborted) {
    const answer = await input.prisma.message
      .findFirst({
        where: { threadId: input.threadId, clientNonce: input.clientNonce },
        select: { blocks: true },
      })
      .catch(() => null);
    if (answer) {
      const blocks = (answer.blocks ?? []) as Array<{ kind?: string; text?: string }>;
      const text = blocks.find((block) => block.kind === "text")?.text;
      // The search ending closes the step; what follows is read from where the onboarding stands now.
      const after = await getOnboardingProgress(
        input.prisma as OnboardingDb,
        input.spaceId,
        input.userId,
      ).catch(() => null);
      const instructions =
        after?.status === "active" && after.current && after.current !== "discovery"
          ? onboardingStepBriefing(after.current)
          : undefined;
      return {
        answered: true,
        ...(text ? { text } : {}),
        ...(instructions && after?.current ? { next: { step: after.current, instructions } } : {}),
      };
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return { answered: false };
}

/** The tool the Orbe calls to say a step it led is finished or skipped. */
export async function onboardingStepDone(input: {
  prisma: Partial<OnboardingDb>;
  bot: { spawnKey?: string | null };
  spaceId: string;
  userId: string;
  args: Record<string, unknown>;
}) {
  if (!isPrimaryBot(input.bot)) return { error: "Only the main bot leads the onboarding." };
  if (!input.prisma.onboardingProgress) return { error: "The onboarding is not available." };
  const step = String(input.args.step ?? "");
  const result = input.args.result === "skipped" ? "skipped" : "done";
  const finished = await finishCurrentStep(
    input.prisma as OnboardingDb,
    { spaceId: input.spaceId, userId: input.userId },
    step,
    result,
  );
  if (!finished)
    return { ok: true, note: "That is not the step the person is on; nothing changed." };
  return { ok: true, ...(finished.next ? { nextStep: finished.next } : { finished: true }) };
}

/**
 * What the main bot is told while the company profile is not complete: where it stands and how to go on. Nothing for
 * the other bots, and nothing once the profile is whole.
 */
export async function onboardingContextOf(input: {
  memory: Pick<MemoryStore, "read">;
  bot: { spawnKey?: string | null };
  context: AdapterContext;
  prisma?:
    | (Pick<PrismaClient, "spaceMember"> & Partial<Pick<PrismaClient, "onboardingProgress">>)
    | undefined;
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
  const guided = input.prisma?.onboardingProgress
    ? await getOnboardingProgress(
        input.prisma as Pick<PrismaClient, "onboardingProgress">,
        input.context.spaceId,
        input.context.userId,
      ).catch(() => null)
    : null;
  // A step the Orbe leads after the profile: it knows what to explain and which tool closes the step.
  const stepBriefing =
    guided?.status === "active" ? onboardingStepBriefing(guided.current) : undefined;
  if (stepBriefing && guided?.current) {
    return [
      "<onboarding>",
      'Você conduz o onboarding guiado, um passo por vez, em português simples e curto, explicando o que está fazendo e por quê, como se a pessoa nunca tivesse usado uma ferramenta assim. Uma ideia por mensagem. Se a pessoa pedir para pular, chame `onboarding_step` com result "skipped". Se mudar de assunto, atenda o pedido e retome depois. Ao começar o passo, o chat mostra uma imagem de exemplo da tela de que ele trata: apoie-se nela (por exemplo, "na imagem acima") em vez de descrevê-la toda.',
      `Passo atual: ${guided.current}`,
      stepBriefing,
      "</onboarding>",
    ].join("\n");
  }
  const snapshot = await input.memory.read(
    { scope: "user", path: COMPANY_PROFILE_PATH },
    input.context,
  );
  const document = snapshot.documents[0];
  const profile = document ? parseCompanyProfile(document.content) : emptyCompanyProfile();
  if (onboardingProgress(profile).percent >= 100) return undefined;
  const answering =
    guided?.status === "active" && (guided.current === "site" || guided.current === "icp");
  return [
    "<onboarding>",
    ...(answering
      ? ONBOARDING_ANSWER_RULES[guided.current as "site" | "icp"]
      : [
          "Conduza o onboarding quando a pessoa pedir para iniciar ou continuar, ou aceitar a sua oferta. Em qualquer outro assunto, atenda o que foi pedido normalmente. Grave com `company_profile_set` só o que a pessoa confirmou.",
        ]),
    // The guided onboarding already offered itself in a card; without one, the offer is the bot's to make, once.
    ...(guided?.status === "active" && guided.current
      ? [
          `Se a pessoa pedir para pular o passo atual (${guided.current}), chame \`onboarding_step\` com esse step e result "skipped" e siga para o que vier.`,
        ]
      : []),
    ...(guided
      ? []
      : [
          "Se for a primeira conversa e o perfil ainda estiver vazio, ofereça começar o onboarding uma vez, depois de atender o pedido, com `ask_user` (por exemplo: Começar agora / Depois). Se a pessoa disser depois, não ofereça de novo.",
        ]),
    "",
    onboardingBriefing(profile),
    "</onboarding>",
  ].join("\n");
}
