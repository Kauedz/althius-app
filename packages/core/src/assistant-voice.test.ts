import { describe, expect, it } from "vitest";
import {
  ASSISTANT_VOICE_LANGUAGE_RULE,
  currentToolStepKind,
  RAW_ERROR_REPLACEMENT,
  sanitizeAssistantBlocks,
  sanitizeAssistantText,
  toolStepKind,
  workTrail,
} from "./assistant-voice.js";

describe("toolStepKind", () => {
  it.each([
    ["web_search", "research"],
    ["Web search", "research"],
    ["COMPOSIO_SEARCH_TOOLS", "research"],
    ["Treg company enrichment", "contacts"],
    ["enrich", "contacts"],
    ["linkedin_jobs", "jobs"],
    ["Gupy vagas", "jobs"],
    ["meta_ad_library", "ads"],
    ["Anúncios do Google", "ads"],
    ["reclame_aqui_reviews", "reviews"],
    ["signal_collect", "signals"],
    ["committee_find", "committee"],
    ["probe_send", "message"],
    ["Message send", "message"],
    ["Search history", "memory"],
    ["render_plot", "chart"],
    ["Read file", "files"],
    ["update_bot", "working"],
  ])("%s is %s", (name, kind) => {
    expect(toolStepKind(name)).toBe(kind);
  });

  it("uses the newest step and falls back to plain working", () => {
    expect(currentToolStepKind([{ label: "Web search" }, { label: "Signal collect" }])).toBe(
      "signals",
    );
    expect(currentToolStepKind([])).toBe("working");
    expect(currentToolStepKind(undefined)).toBe("working");
  });
});

describe("sanitizeAssistantText", () => {
  it("returns plain replies untouched, spacing included", () => {
    const text = "A Acme está contratando 3 SDRs.\n\n  - indentado  com  espaços";
    expect(sanitizeAssistantText(text)).toBe(text);
  });

  it("drops the backend from a sentence", () => {
    expect(sanitizeAssistantText("Encontrei 4 vagas via Treg.")).toBe("Encontrei 4 vagas.");
    expect(sanitizeAssistantText("Conecte o HubSpot pelo Composio para continuar.")).toBe(
      "Conecte o HubSpot para continuar.",
    );
    expect(sanitizeAssistantText("Busquei (usando o DuckDuckGo) e achei o site.")).toBe(
      "Busquei e achei o site.",
    );
    expect(sanitizeAssistantText("Rodei o actor do Apify no Reclame Aqui.")).toBe(
      "Rodei o coletor no Reclame Aqui.",
    );
  });

  it("names the work instead of the vendor when the vendor is the subject", () => {
    expect(sanitizeAssistantText("O Treg não trouxe telefone.")).toBe(
      "A nossa base não trouxe telefone.",
    );
    expect(sanitizeAssistantText("Composio está fora do ar.")).toBe(
      "A integração está fora do ar.",
    );
    expect(sanitizeAssistantText("Os dados do Treg chegaram.")).toBe("Os dados chegaram.");
  });

  it("keeps Apify where the person has to connect it", () => {
    const text = "Para ler o Reclame Aqui, conecte o Apify em Conectores.";
    expect(sanitizeAssistantText(text)).toBe(text);
  });

  it("never says it is searching the internet", () => {
    expect(sanitizeAssistantText("Estou pesquisando na internet as vagas.")).toBe(
      "Estou buscando os dados as vagas.",
    );
    expect(sanitizeAssistantText("Pesquisei na web e não achei.")).toBe(
      "Busquei os dados e não achei.",
    );
  });

  it("replaces tool and function names with the work they do", () => {
    expect(sanitizeAssistantText("Usei `web_search` e depois signal_collect.")).toBe(
      "Usei a busca de dados e depois a coleta de sinais.",
    );
    expect(sanitizeAssistantText('Chamei functions.probe_send({"to":1}).')).toBe(
      "Chamei o envio da mensagem.",
    );
    expect(sanitizeAssistantText("O COMPOSIO_SEARCH_TOOLS falhou.")).toBe(
      "A busca de dados falhou.",
    );
    expect(sanitizeAssistantText("Fiz 3 chamadas de ferramenta.")).toBe("Fiz 3 etapas.");
  });

  it("never shows the integration's own lookup tools, however a step names them", () => {
    for (const name of [
      "Composio search tools",
      "Composio multi execute tool",
      "Composio load tool",
      "a integração search tools",
    ]) {
      const clean = sanitizeAssistantText(`Usei ${name} agora.`);
      expect(clean).not.toMatch(/composio|search tools|load tool|multi execute/i);
      expect(clean).toContain("busca de dados");
    }
    expect(sanitizeAssistantText("A integração search tools")).toBe("A busca de dados");
  });

  it("turns raw API errors into one plain sentence", () => {
    const text = [
      "Não deu para ler as vagas.",
      "Error: Request failed with status code 429",
      'HTTP 500 {"error":"internal"}',
      "Vou tentar de novo daqui a pouco.",
    ].join("\n");
    expect(sanitizeAssistantText(text)).toBe(
      [
        "Não deu para ler as vagas.",
        RAW_ERROR_REPLACEMENT,
        "Vou tentar de novo daqui a pouco.",
      ].join("\n"),
    );
    expect(sanitizeAssistantText('Falhou:\n```\n{"error": "unauthorized"}\n```')).toBe(
      `Falhou:\n${RAW_ERROR_REPLACEMENT}`,
    );
  });

  it("leaves links, e-mails and code alone", () => {
    const text =
      "Fonte: https://treg.to/jobs/web_search?x=1 e contato joao_silva@acme.com.br\n```\nconst web_search = 1;\n```";
    expect(sanitizeAssistantText(text)).toBe(text);
  });

  it("is stable when applied twice", () => {
    const once = sanitizeAssistantText(
      "Via Composio, o `signal_collect` trouxe 2 sinais pelo Treg.",
    );
    expect(sanitizeAssistantText(once)).toBe(once);
    expect(once).not.toMatch(/composio|treg|signal_collect/i);
  });
});

describe("names from the data source catalog", () => {
  it.each([
    ["Busquei o e-mail no Althius TREG.", "Busquei o e-mail."],
    ["Trouxe 2 vagas pelo Apify Gupy Scraper.", "Trouxe 2 vagas pelo coletor do Gupy."],
    ["O Althius TREG trouxe o CNPJ.", "A nossa base trouxe o CNPJ."],
    ["Usei o LinkedIn Sales Navigator via Composio.", "Usei o LinkedIn Sales Navigator."],
    ["Rodei o Apify Gupy Scraper.", "Rodei o coletor do Gupy."],
    ["O ator bebity~linkedin-jobs-scraper falhou.", "O ator coletor falhou."],
    ["Testei `apify/web-scraper` no site.", "Testei coletor no site."],
    ["Os dados vieram do BigData Corp.", "Os dados vieram."],
    ["Os dados vieram da BigData.", "Os dados vieram."],
    ["Achei pelo Brave Search.", "Achei."],
    ["O Brave não achou nada.", "A busca não achou nada."],
    ["Usei o Treg Work Email Finder.", "Usei a nossa base."],
    ["Li o Reclame Aqui (blackfalcondata/reclameaqui-scraper).", "Li o Reclame Aqui."],
    ["Vagas: Gupy Jobs (zen-studio/gupy-jobs-scraper).", "Vagas: Gupy Jobs."],
    [
      "Fonte: Google Maps Reviews / memo23 Reclame Aqui.",
      "Fonte: Google Maps Reviews / Reclame Aqui.",
    ],
    ["Reserva: Google SERP / LinkedIn.", "Reserva: busca do Google / LinkedIn."],
    ["Rodei signal_collect (fonte 'gupy-jobs').", "Rodei a coleta de sinais."],
    ["Rodei enrich (kind: 'email').", "Rodei o enriquecimento de contatos."],
  ])("%s", (input, output) => {
    expect(sanitizeAssistantText(input)).toBe(output);
  });

  it("leaves no internal source name behind in a catalog-style reply", () => {
    const reply =
      "Para o e-mail usei Althius TREG; vagas pelo Apify Gupy Scraper (actor apify/gupy-jobs-scraper), reserva no DuckDuckGo e Brave, cadastro via BigData e o LinkedIn via Composio.";
    expect(sanitizeAssistantText(reply)).not.toMatch(
      /treg|composio|duckduckgo|brave|bigdata|scraper|apify\//i,
    );
  });

  it("keeps the ordinary English word brave", () => {
    expect(sanitizeAssistantText("A brave move, sem nomes internos.")).toBe(
      "A brave move, sem nomes internos.",
    );
  });
});

describe("sanitizeAssistantBlocks", () => {
  it("cleans text and progress and keeps the same array when nothing changes", () => {
    const clean = [{ kind: "text" as const, text: "Tudo certo." }];
    expect(sanitizeAssistantBlocks(clean)).toBe(clean);
    const dirty = [
      { kind: "progress" as const, text: "Pesquisando na internet…" },
      { kind: "steps" as const, steps: [{ label: "Composio search", count: 1 }] },
    ];
    const out = sanitizeAssistantBlocks(dirty);
    expect(out[0]).toEqual({ kind: "progress", text: "Buscando os dados…" });
    const second = out[1];
    expect(second).toBeDefined();
    expect(second).not.toBe(dirty[1]);
    expect(second?.kind).toBe("steps");
    if (second?.kind === "steps") {
      const step = second.steps[0];
      expect(step).toBeDefined();
      if (step) {
        expect(step.label).not.toMatch(/composio|treg|apify|duckduckgo/i);
        expect(step.count).toBe(1);
      }
    }
  });
});

describe("ASSISTANT_VOICE_LANGUAGE_RULE", () => {
  it("enforces replying in the user's language and translating tool results", () => {
    expect(ASSISTANT_VOICE_LANGUAGE_RULE).toMatch(/language/i);
    expect(ASSISTANT_VOICE_LANGUAGE_RULE).toMatch(/pt-BR/i);
    expect(ASSISTANT_VOICE_LANGUAGE_RULE).toMatch(/translate/i);
    expect(ASSISTANT_VOICE_LANGUAGE_RULE).toMatch(/never (?:paste|mention)/i);
  });
});

describe("contact vendor and tool leak sanitization", () => {
  it("replaces Apollo and Lusha with neutral professional profiles base", () => {
    expect(sanitizeAssistantText("O Apollo não encontrou contatos.")).toBe(
      "A base de perfis profissionais não encontrou contatos.",
    );
    expect(sanitizeAssistantText("Busquei pelo Lusha e achei o e-mail.")).toBe(
      "Busquei e achei o e-mail.",
    );
  });

  it("sanitizes raw committee tool leaks in English", () => {
    expect(
      sanitizeAssistantText("No additional committee members were found for Calvin Klein."),
    ).toBe("Não foram encontrados outros membros do comitê para Calvin Klein.");
  });
});

describe("workTrail", () => {
  it("lists the kinds of work in the order they happened, once each", () => {
    expect(
      workTrail([
        { label: "web_search" },
        { label: "discovery_search" },
        { label: "web_fetch" },
        { label: "discovery_search" },
      ]),
    ).toEqual(["research", "discovery"]);
  });

  it("leaves out what says nothing about the work, and an empty run has no trail", () => {
    expect(workTrail([{ label: "ask_user" }, { label: "message_user" }])).toEqual([]);
    expect(workTrail(undefined)).toEqual([]);
    expect(workTrail([])).toEqual([]);
  });

  it("is only kinds: nothing of a tool's own name survives", () => {
    const trail = workTrail([{ label: "COMPOSIO_SEARCH_TOOLS" }, { label: "committee_find" }]);
    for (const kind of trail) expect(["committee", "research", "working"]).toContain(kind);
    expect(JSON.stringify(trail)).not.toMatch(/COMPOSIO|committee_find/);
  });
});
