import type { ConnectorRegistry } from "@althius/adapters";
import type { Actor, MessageBlock, OnboardingState, OnboardingTrack } from "@althius/contracts";
import {
  isPrimaryBot,
  isPrimaryBotName,
  nextOnboardingStep,
  ONBOARDING_STEPS,
  onboardingOptionId,
  parseOnboardingOptionId,
} from "@althius/contracts";
import type { Prisma, PrismaClient, ThreadEvents } from "@althius/db";
import {
  activateOnboarding,
  appendEventInTransaction,
  createThreadMessageInTransaction,
  endOnboarding,
  finishOnboardingStep,
  getOnboardingProgress,
  IsolationError,
  isSpaceOwner,
  startOnboardingProgress,
} from "@althius/db";
import { requireBotThread } from "./bot-thread.js";
import { allowMcpServersForBot } from "./mcp-assignments.js";
import { startMemberOnboarding } from "./onboarding.js";

type Locale = "pt-BR" | "en";

export type OnboardingFlowDeps = {
  prisma: PrismaClient;
  events: ThreadEvents;
  connectors: ConnectorRegistry;
  /** Makes the person's Orbe when they have none. */
  createOrbe: (actor: Actor) => Promise<{ id: string }>;
};

type Target = { spaceId: string; botId: string; threadId: string };

const COPY = {
  "pt-BR": {
    welcome: (name: string | undefined) =>
      `${name ? `Oi, ${name}!` : "Oi!"} Eu sou o Orbe, o assistente do Althius. Eu encontro empresas que combinam com o seu negócio, descubro quem decide a compra e preparo as mensagens para falar com elas. Nada é enviado sem a sua aprovação.`,
    afterOffer:
      "Ótimo! Eu encontro empresas que combinam com o seu negócio, descubro quem decide a compra e preparo as mensagens para falar com elas. Nada é enviado sem a sua aprovação.",
    ready:
      "Primeiro eu preciso entender o seu negócio. Leva poucos minutos e você pode parar quando quiser.",
    go: "Vamos!",
    notNow: "Agora não",
    invite: (name: string | undefined) =>
      `${name ? `Oi, ${name}!` : "Oi!"} Eu sou o Orbe. Posso te mostrar o Althius passo a passo e montar com você o perfil da sua empresa. Quer fazer isso agora?`,
    show: "Mostrar agora",
    later: "Tudo bem. Quando quiser, é só me chamar.",
    site: "Qual é o site da sua empresa? Com ele eu já entendo o que vocês vendem e para quem.",
    noSite: "Não tenho site",
    icp: "Sem problema. Vamos montar o perfil do seu cliente ideal. Me conta, em uma frase: o que a sua empresa vende?",
  },
  en: {
    welcome: (name: string | undefined) =>
      `${name ? `Hi ${name}!` : "Hi!"} I'm Orbe, the Althius assistant. I find companies that fit your business, work out who decides the purchase and prepare the messages to reach them. Nothing is sent without your approval.`,
    afterOffer:
      "Great! I find companies that fit your business, work out who decides the purchase and prepare the messages to reach them. Nothing is sent without your approval.",
    ready:
      "First I need to understand your business. It takes a few minutes and you can stop whenever you like.",
    go: "Let's go!",
    notNow: "Not now",
    invite: (name: string | undefined) =>
      `${name ? `Hi ${name}!` : "Hi!"} I'm Orbe. I can walk you through Althius step by step and build your company profile with you. Want to do that now?`,
    show: "Show me now",
    later: "No problem. Just call me whenever you like.",
    site: "What is your company's website? With it I can already tell what you sell and to whom.",
    noSite: "I don't have a website",
    icp: "No problem. Let's build your ideal customer profile. Tell me in one sentence: what does your company sell?",
  },
} as const;

async function post(
  deps: OnboardingFlowDeps,
  target: Target,
  blocks: MessageBlock[],
  markUnread = true,
): Promise<void> {
  const committed = await deps.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const message = await createThreadMessageInTransaction(tx, {
      threadId: target.threadId,
      role: "bot",
      markUnread,
      blocks,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: target.spaceId,
      threadId: target.threadId,
      botId: target.botId,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "bot", blocks },
    });
    return event;
  });
  await deps.events.notify(target.threadId, committed.seq);
}

const choice = (question: string, options: { id: string; label: string }[]): MessageBlock => ({
  kind: "choice",
  question,
  options: options.map((option, index) => ({
    id: option.id,
    letter: String.fromCharCode(65 + index),
    label: option.label,
  })),
});

/** The person's own Orbe: the one onboarding created, or the first one they have. */
async function findOrbe(deps: OnboardingFlowDeps, actor: Actor) {
  const bots = await deps.prisma.bot.findMany({
    where: { spaceId: actor.spaceId, userId: actor.userId, archivedAt: null },
    orderBy: { createdAt: "asc" },
    include: { thread: true },
  });
  return (
    bots.find((bot) => isPrimaryBot(bot) && bot.thread) ??
    // An Orbe made before bots carried the spawn key.
    bots.find((bot) => isPrimaryBotName(bot.name) && bot.thread) ??
    null
  );
}

async function ensureOrbe(deps: OnboardingFlowDeps, actor: Actor) {
  const found = await findOrbe(deps, actor);
  if (found?.thread) return { bot: found, thread: found.thread };
  let created: { id: string };
  try {
    created = await deps.createOrbe(actor);
  } catch (error) {
    // Another tab made it between the look and the create; the unique spawn key makes that the one to use.
    const winner = await findOrbe(deps, actor);
    if (!winner?.thread) throw error;
    return { bot: winner, thread: winner.thread };
  }
  await allowMcpServersForBot(deps.prisma, actor, created.id).catch(() => undefined);
  return requireBotThread(deps, actor, created.id);
}

async function firstName(deps: OnboardingFlowDeps, actor: Actor): Promise<string | undefined> {
  const user = await deps.prisma.user.findUnique({
    where: { id: actor.userId },
    select: { name: true },
  });
  return user?.name?.trim().split(/\s+/)[0] || undefined;
}

/** What the Orbe says when a step begins. */
async function postStep(
  deps: OnboardingFlowDeps,
  actor: Actor,
  target: Target,
  locale: Locale,
  step: string,
  /** The person was already greeted by the offer they just accepted, so the welcome does not greet again. */
  greeted = false,
): Promise<void> {
  const copy = COPY[locale];
  if (step === "welcome") {
    const name = greeted ? undefined : await firstName(deps, actor);
    await post(deps, target, [
      { kind: "text", text: greeted ? copy.afterOffer : copy.welcome(name) },
    ]);
    await post(deps, target, [
      choice(copy.ready, [
        { id: onboardingOptionId("next", "welcome"), label: copy.go },
        { id: onboardingOptionId("skipall"), label: copy.notNow },
      ]),
    ]);
    return;
  }
  if (step === "site") {
    await post(deps, target, [
      choice(copy.site, [{ id: onboardingOptionId("skip", "site"), label: copy.noSite }]),
    ]);
    return;
  }
  if (step === "icp") {
    await post(deps, target, [{ kind: "text", text: copy.icp }]);
  }
}

function stateOf(
  row: Awaited<ReturnType<typeof getOnboardingProgress>>,
  track: OnboardingTrack,
  botId: string,
): OnboardingState {
  return {
    status: row?.status ?? null,
    track: row?.track ?? track,
    current: row?.current ?? null,
    steps: row?.steps ?? {},
    botId,
  };
}

/**
 * Makes sure the person has their Orbe and offers the onboarding that fits them, once. A new owner is taken through it
 * at once; an owner who already used the app is asked first; a member gets the shorter one for new members.
 */
export async function beginOnboarding(
  deps: OnboardingFlowDeps,
  actor: Actor,
  locale: Locale = "pt-BR",
): Promise<OnboardingState> {
  const { bot, thread } = await ensureOrbe(deps, actor);
  const track: OnboardingTrack = (await isSpaceOwner(deps.prisma, actor)) ? "owner" : "member";
  const existing = await getOnboardingProgress(deps.prisma, actor.spaceId, actor.userId);
  if (existing) return stateOf(existing, track, bot.id);

  const target: Target = { spaceId: actor.spaceId, botId: bot.id, threadId: thread.id };
  const hasHistory = (await deps.prisma.message.count({ where: { threadId: thread.id } })) > 0;
  const status = track === "owner" && hasHistory ? "invited" : "active";
  const first = ONBOARDING_STEPS[track][0];
  const { row, created } = await startOnboardingProgress(deps.prisma, {
    spaceId: actor.spaceId,
    userId: actor.userId,
    track,
    status: track === "member" && hasHistory ? "done" : status,
    current: status === "invited" || (track === "member" && hasHistory) ? null : first,
    locale,
  });
  // Only the request that started it speaks; one that lost the race to another tab stays quiet.
  if (!created) return stateOf(row, track, bot.id);

  if (track === "member") {
    if (!hasHistory) {
      await startMemberOnboarding(deps, actor, bot.id, locale);
      await finishOnboardingStep(deps.prisma, {
        spaceId: actor.spaceId,
        userId: actor.userId,
        step: "welcome",
        result: "done",
        next: "connect",
      });
      const done = await finishOnboardingStep(deps.prisma, {
        spaceId: actor.spaceId,
        userId: actor.userId,
        step: "connect",
        result: "done",
        next: null,
      });
      return stateOf(done, track, bot.id);
    }
    return stateOf(row, track, bot.id);
  }

  if (status === "invited") {
    const copy = COPY[locale];
    const name = await firstName(deps, actor);
    await post(deps, target, [
      choice(copy.invite(name), [
        { id: onboardingOptionId("start"), label: copy.show },
        { id: onboardingOptionId("later"), label: copy.notNow },
      ]),
    ]);
  } else {
    await postStep(deps, actor, target, locale, first);
  }
  return stateOf(row, track, bot.id);
}

export async function onboardingState(
  deps: OnboardingFlowDeps,
  actor: Actor,
): Promise<OnboardingState> {
  const { bot } = await ensureOrbe(deps, actor);
  const track: OnboardingTrack = (await isSpaceOwner(deps.prisma, actor)) ? "owner" : "member";
  return stateOf(
    await getOnboardingProgress(deps.prisma, actor.spaceId, actor.userId),
    track,
    bot.id,
  );
}

/** Marks the choice the person just answered, so it shows as answered and cannot be answered twice. */
async function claimChoice(
  deps: OnboardingFlowDeps,
  target: Target,
  optionId: string,
): Promise<boolean> {
  const claimed = await deps.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT id FROM threads WHERE id = ${target.threadId} FOR UPDATE`;
    const recent = await tx.message.findMany({
      where: { threadId: target.threadId },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    const pending = recent.find((message) =>
      (message.blocks as MessageBlock[]).some(
        (block) =>
          block.kind === "choice" &&
          !block.answerId &&
          block.options.some((option) => option.id === optionId),
      ),
    );
    if (!pending) return null;
    const blocks = (pending.blocks as MessageBlock[]).map((block) =>
      block.kind === "choice" && block.options.some((option) => option.id === optionId)
        ? { ...block, answerId: optionId }
        : block,
    );
    await tx.message.update({ where: { id: pending.id }, data: { blocks } });
    return appendEventInTransaction(tx, {
      spaceId: target.spaceId,
      threadId: target.threadId,
      botId: target.botId,
      type: "thread.message.updated",
      payload: { messageId: pending.id, role: "bot", blocks },
    });
  });
  if (!claimed) return false;
  await deps.events.notify(target.threadId, claimed.seq);
  return true;
}

/**
 * Handles an answer to an onboarding card. Returns false when the option is not an onboarding one, so the caller can
 * treat it as an ordinary choice.
 */
export async function answerOnboardingOption(
  deps: OnboardingFlowDeps,
  actor: Actor,
  botId: string,
  optionId: string,
): Promise<boolean> {
  const parsed = parseOnboardingOptionId(optionId);
  if (!parsed) return false;
  const { bot, thread } = await requireBotThread(deps, actor, botId);
  if (!isPrimaryBot(bot)) throw new IsolationError();
  const target: Target = { spaceId: actor.spaceId, botId: bot.id, threadId: thread.id };
  const progress = await getOnboardingProgress(deps.prisma, actor.spaceId, actor.userId);
  if (!progress) throw new IsolationError();
  if (!(await claimChoice(deps, target, optionId))) return true;
  const copy = COPY[progress.locale];
  const ids = { spaceId: actor.spaceId, userId: actor.userId };

  if (parsed.action === "later" || parsed.action === "skipall") {
    await endOnboarding(deps.prisma, ids);
    await post(deps, target, [{ kind: "text", text: copy.later }], false);
    return true;
  }
  if (parsed.action === "start") {
    const first = ONBOARDING_STEPS[progress.track][0];
    await activateOnboarding(deps.prisma, { ...ids, current: first });
    await postStep(deps, actor, target, progress.locale, first, true);
    return true;
  }
  const step = parsed.step;
  if (!step || progress.current !== step) return true;
  const next = nextOnboardingStep(progress.track, step);
  await finishOnboardingStep(deps.prisma, {
    ...ids,
    step,
    result: parsed.action === "skip" ? "skipped" : "done",
    next,
  });
  if (next) await postStep(deps, actor, target, progress.locale, next);
  return true;
}
