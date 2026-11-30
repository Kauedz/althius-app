import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import {
  COMPANY_PROFILE_PATH,
  PRIMARY_BOT_SPAWN_KEY,
  parseCompanyProfile,
} from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  advanceOnboardingStep,
  awaitOnboardingSearch,
  companyProfileSet,
  onboardingContextOf,
  onboardingStepDone,
} from "./company-profile-tools.js";

const PRIMARY = { id: "orb", spawnKey: PRIMARY_BOT_SPAWN_KEY };
const OTHER = { id: "bot-2", spawnKey: null };

function memoryWith(content?: string) {
  const documents =
    content === undefined ? [] : [{ path: COMPANY_PROFILE_PATH, content, revision: 4 }];
  return {
    read: vi.fn(async () => ({ documents })),
    commit: vi.fn(async () => ({ path: COMPANY_PROFILE_PATH, revision: 5 })),
  };
}

const prisma = (role: string | null = "owner") =>
  ({ spaceMember: { findFirst: vi.fn(async () => (role ? { role } : null)) } }) as never;

const base = {
  context: { spaceId: "ws_1", userId: "u1" },
  spaceId: "ws_1",
  userId: "u1",
  bot: PRIMARY,
  runId: "run-1",
  threadId: "thread-1",
};

const run = (args: Record<string, unknown>, over: Record<string, unknown> = {}) => {
  const memory = memoryWith(over.content as string | undefined);
  const input = {
    ...base,
    memory,
    prisma: prisma("role" in over ? (over.role as string | null) : "owner"),
    ...over,
    args,
  };
  return { memory, result: companyProfileSet(input as never) };
};

const written = (memory: ReturnType<typeof memoryWith>) =>
  (memory.commit.mock.calls[0] as unknown as [{ content: string }])[0].content;

describe("company_profile_set", () => {
  it("creates the profile with what the person confirmed, and says how far the onboarding is", async () => {
    const { memory, result } = run({
      node: "product",
      items: [{ text: "Embalagem flexível sob medida" }, { label: "Prazo", text: "15 dias" }],
    });
    const answer = await result;
    expect(memory.commit).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "user",
        path: COMPANY_PROFILE_PATH,
        expectedRevision: 0,
        sourceRunId: "run-1",
        sourceThreadId: "thread-1",
      }),
      base.context,
    );
    expect(parseCompanyProfile(written(memory)).nodes.product).toEqual([
      { text: "Embalagem flexível sob medida" },
      { label: "Prazo", text: "15 dias" },
    ]);
    expect(answer).toMatchObject({ ok: true, percent: 15 });
    expect((answer as { missing: unknown[] }).missing.length).toBeGreaterThan(0);
  });

  it("adds to what is there without losing the rest of the document, and never twice", async () => {
    const content =
      "# Acme\n\nWebsite: https://acme.test\n\n## ICP\n- Segmento: alimentos\n\n## Notas\nficam\n";
    const { memory, result } = run(
      {
        node: "icp",
        items: [
          { label: "Segmento", text: "alimentos" },
          { label: "Região", text: "Sul" },
        ],
      },
      { content },
    );
    await result;
    const profile = parseCompanyProfile(written(memory));
    expect(profile.nodes.icp).toEqual([
      { label: "Segmento", text: "alimentos" },
      { label: "Região", text: "Sul" },
    ]);
    expect(profile.website).toBe("https://acme.test");
    expect(written(memory)).toContain("## Notas\nficam");
    expect(
      (memory.commit.mock.calls[0] as unknown as [{ expectedRevision: number }])[0]
        .expectedRevision,
    ).toBe(4);
  });

  it("replaces a node when asked to, for a correction", async () => {
    const content = "# Acme\n\n## Dores\n- Frete caro\n- Atraso\n";
    const { memory, result } = run(
      { node: "pains", mode: "replace", items: [{ text: "Falta de prazo" }] },
      { content },
    );
    await result;
    expect(parseCompanyProfile(written(memory)).nodes.pains).toEqual([{ text: "Falta de prazo" }]);
  });

  it("sets the website and the sector as single values", async () => {
    const site = run({ node: "website", value: "https://acme.test" });
    await site.result;
    expect(parseCompanyProfile(written(site.memory)).website).toBe("https://acme.test");
    const sector = run({ node: "sector", value: "Embalagens" });
    await sector.result;
    expect(parseCompanyProfile(written(sector.memory)).sector).toBe("Embalagens");
  });

  it("refuses a bot that is not the main one, a member who cannot edit, and what it does not understand", async () => {
    const items = [{ text: "x" }];
    const other = run({ node: "icp", items }, { bot: OTHER });
    expect(await other.result).toEqual({ error: "Only the main bot sets up the company profile." });
    const member = run({ node: "icp", items }, { role: "member" });
    expect(await member.result).toEqual({
      error: "Only space owners and admins can edit the company profile.",
    });
    const stranger = run({ node: "icp", items }, { role: null });
    expect(await stranger.result).toEqual({
      error: "Only space owners and admins can edit the company profile.",
    });
    expect(await run({ node: "colors", items }).result).toEqual({
      error: expect.stringContaining("node is one of"),
    });
    expect(await run({ node: "icp", items: [] }).result).toEqual({
      error: expect.stringContaining("items"),
    });
    expect(await run({ node: "website" }).result).toEqual({
      error: expect.stringContaining("value"),
    });
    for (const refused of [other, member, stranger])
      expect(refused.memory.commit).not.toHaveBeenCalled();
  });

  it("answers the conflict when the document changed meanwhile, instead of overwriting it", async () => {
    const memory = memoryWith("# Acme\n");
    memory.commit.mockRejectedValueOnce(new Error(MEMORY_REVISION_CONFLICT_ERROR));
    const answer = await companyProfileSet({
      ...base,
      memory,
      prisma: prisma(),
      args: { node: "icp", items: [{ text: "x" }] },
    } as never);
    expect(answer).toEqual({ error: MEMORY_REVISION_CONFLICT_ERROR });
  });
});

describe("the onboarding the main bot carries", () => {
  const input = (bot: object, content?: string) => ({
    memory: memoryWith(content),
    bot,
    context: base.context,
  });

  it("gives the main bot the state and the method while the profile is incomplete", async () => {
    const text = await onboardingContextOf(input(PRIMARY) as never);
    expect(text).toContain("<onboarding>");
    expect(text).toContain("Estado atual do onboarding (0% completo)");
    expect(text).toContain("company_profile_set");
    expect(text).toContain("ask_user");
  });

  it("gives nothing to the other bots, nor once the profile is complete", async () => {
    expect(await onboardingContextOf(input(OTHER) as never)).toBeUndefined();
    const complete = [
      "# Acme",
      "Website: https://acme.test",
      "Setor: Embalagens",
      "## ICP\n- Segmento: a\n- Porte: b\n- Região: c\n- Gatilho: d",
      "## Persona\n- Cargo: a\n- Área: b",
      "## Produto\n- a\n- b",
      "## Dores\n- a\n- b",
      "## Fora do alvo\n- a\n- b",
    ].join("\n\n");
    expect(await onboardingContextOf(input(PRIMARY, complete) as never)).toBeUndefined();
  });
});

describe("the guided onboarding the main bot leads", () => {
  type Progress = {
    status: string;
    current: string | null;
    track: string;
    steps: object;
    locale: string;
  };
  const guided = (row: Progress | null, owner = "owner") => {
    const state = { row };
    const prismaWith = {
      spaceMember: { findFirst: vi.fn(async () => ({ role: owner })) },
      onboardingProgress: {
        findUnique: vi.fn(async () => state.row),
        update: vi.fn(async ({ data }: { data: Partial<Progress> }) => {
          state.row = { ...state.row!, ...data };
        }),
      },
    };
    return { prisma: prismaWith as never, state };
  };
  const row = (current: string): Progress => ({
    status: "active",
    current,
    track: "owner",
    steps: {},
    locale: "pt-BR",
  });
  const input = { spaceId: "ws_1", userId: "u1", bot: PRIMARY };

  it("tells the Orbe what to do in the step the person is on, even once the profile is complete", async () => {
    const { prisma: p } = guided(row("discovery"));
    const text = await onboardingContextOf({
      memory: memoryWith() as never,
      bot: PRIMARY,
      context: { spaceId: "ws_1", userId: "u1" } as never,
      prisma: p,
    });
    expect(text).toContain("Passo atual: discovery");
    expect(text).toContain("10 empresas de graça");
    expect(text).toContain("onboarding_step");
  });

  it("closes the step the Orbe names, moves on, and answers what to do next", async () => {
    const { prisma: p, state } = guided(row("accounts"));
    const result = await onboardingStepDone({ ...input, prisma: p, args: { step: "accounts" } });
    expect(result).toMatchObject({ ok: true, nextStep: { step: "enrich" } });
    expect(state.row).toMatchObject({ current: "enrich", steps: { accounts: "done" } });
  });

  it("skips a step when asked, and says it is finished after the last one", async () => {
    const { prisma: p, state } = guided(row("bots"));
    const result = await onboardingStepDone({
      ...input,
      prisma: p,
      args: { step: "bots", result: "skipped" },
    });
    expect(result).toEqual({ ok: true, finished: true });
    expect(state.row).toMatchObject({ status: "done", steps: { bots: "skipped" } });
  });

  it("changes nothing for a step the person is not on, and for any bot but the main one", async () => {
    const { prisma: p, state } = guided(row("enrich"));
    const wrong = await onboardingStepDone({ ...input, prisma: p, args: { step: "crm" } });
    expect(wrong).toMatchObject({ ok: true, note: expect.stringContaining("nothing changed") });
    expect(state.row?.current).toBe("enrich");
    const other = await onboardingStepDone({
      ...input,
      bot: OTHER,
      prisma: p,
      args: { step: "enrich" },
    });
    expect(other).toEqual({ error: "Only the main bot leads the onboarding." });
  });

  it("hands the first led step to the Orbe when the profile is finished", async () => {
    const { prisma: p, state } = guided(row("icp"));
    const full = JSON.stringify({});
    expect(full).toBe("{}");
    state.row = row("icp");
    const next = await onboardingStepDone({ ...input, prisma: p, args: { step: "icp" } });
    expect(next).toMatchObject({
      nextStep: { step: "discovery", instructions: expect.stringContaining("discovery_search") },
    });
  });

  it("treats what the person writes in the site step as the answer, never as a task", async () => {
    const { prisma: p } = guided(row("site"));
    const text = await onboardingContextOf({
      memory: memoryWith() as never,
      bot: PRIMARY,
      context: { spaceId: "ws_1", userId: "u1" } as never,
      prisma: p,
    });
    expect(text).toContain("responde à sua pergunta do site");
    expect(text).toContain("NUNCA pergunte o que ela quer que você faça com o endereço");
    expect(text).toContain("node website");
    expect(text).toContain("`web_search`");
    expect(text).toContain("nunca peça à pessoa um link nem uma captura de tela");
    expect(text).not.toContain("Em qualquer outro assunto, atenda o que foi pedido normalmente");
  });

  it("keeps the profile step quick: one answer, one question", async () => {
    const { prisma: p } = guided(row("icp"));
    const text = await onboardingContextOf({
      memory: memoryWith() as never,
      bot: PRIMARY,
      context: { spaceId: "ws_1", userId: "u1" } as never,
      prisma: p,
    });
    expect(text).toContain("faça a próxima pergunta, uma por vez");
    expect(text).toContain("Sem listas de perguntas");
  });
});

describe("awaitOnboardingSearch", () => {
  const progress = (current: string) => ({
    status: "active",
    current,
    track: "owner",
    steps: {},
    locale: "pt-BR",
  });
  const setup = (rows: Array<ReturnType<typeof progress> | null>, answers: unknown[]) => {
    const findUnique = vi.fn();
    for (const row of rows) findUnique.mockResolvedValueOnce(row);
    const findFirst = vi.fn(async () => null as unknown);
    for (const answer of answers) findFirst.mockResolvedValueOnce(answer);
    return {
      prisma: { onboardingProgress: { findUnique }, message: { findFirst } } as never,
      findFirst,
    };
  };
  const input = (prisma: never, over: Record<string, unknown> = {}) => ({
    prisma,
    bot: PRIMARY,
    spaceId: "ws_1",
    userId: "u1",
    threadId: "thread-1",
    clientNonce: "discovery.search:run-1:call-1",
    signal: new AbortController().signal,
    intervalMs: 1,
    timeoutMs: 200,
    ...over,
  });

  it("waits for the search's answer and hands over the step that follows", async () => {
    const { prisma: p } = setup(
      [progress("discovery"), progress("accounts")],
      [null, { blocks: [{ kind: "text", text: "A busca terminou e encontrou 10 empresas" }] }],
    );
    const result = await awaitOnboardingSearch(input(p));
    expect(result?.answered).toBe(true);
    expect(result?.text).toContain("10 empresas");
    expect(result?.next?.step).toBe("accounts");
    expect(result?.next?.instructions).toContain("Contas e Contatos");
  });

  it("gives up waiting when the search takes longer, leaving the chat to announce it", async () => {
    const { prisma: p } = setup([progress("discovery")], []);
    const result = await awaitOnboardingSearch(input(p, { timeoutMs: 20 }));
    expect(result).toEqual({ answered: false });
  });

  it("does not wait for anyone who is not in the discovery step or is not the main bot", async () => {
    const elsewhere = setup([progress("accounts")], []);
    expect(await awaitOnboardingSearch(input(elsewhere.prisma))).toBeUndefined();
    const other = setup([progress("discovery")], []);
    expect(await awaitOnboardingSearch(input(other.prisma, { bot: OTHER }))).toBeUndefined();
    expect(other.findFirst).not.toHaveBeenCalled();
  });
});

describe("advanceOnboardingStep", () => {
  it("does nothing for a bot that is not the main one", async () => {
    expect(
      await advanceOnboardingStep({
        prisma: { onboardingProgress: {} } as never,
        bot: OTHER,
        spaceId: "ws_1",
        userId: "u1",
        step: "discovery",
      }),
    ).toBe(false);
  });
});
