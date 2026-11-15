import type { MessageBlock } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { isQuickMessage, QUICK_MESSAGE_MAX_CHARS } from "./quick-message.js";

const text = (value: string): MessageBlock[] => [{ kind: "text", text: value }];

describe("isQuickMessage", () => {
  it.each([
    "Oi, tudo bem?",
    "O que é um ICP?",
    "Qual a diferença entre MQL e SQL?",
    "Obrigado!",
    "What does SDR stand for?",
  ])("is quick for a short question or chat: %s", (message) => {
    expect(isQuickMessage(text(message))).toBe(true);
  });

  it.each([
    "Envie um e-mail para a Ana",
    "Pesquise a empresa Acme",
    "Crie uma sequência para os leads de hoje",
    "Qual é o resumo da conversa? Resuma.",
    "Procure contatos da Acme",
    "Schedule a call with Ana",
    "Update the stage of Acme",
  ])("keeps the main model when it asks to act: %s", (message) => {
    expect(isQuickMessage(text(message))).toBe(false);
  });

  it("keeps the main model for links, code, mentions and long or multi-paragraph messages", () => {
    expect(isQuickMessage(text("O que é isso? https://exemplo.com"))).toBe(false);
    expect(isQuickMessage(text("O que faz ```a=1```?"))).toBe(false);
    expect(isQuickMessage(text("O que é @Acme?"))).toBe(false);
    expect(isQuickMessage(text("a".repeat(QUICK_MESSAGE_MAX_CHARS + 1)))).toBe(false);
    expect(isQuickMessage(text("Primeira?\nSegunda?\nTerceira?"))).toBe(false);
  });

  it("keeps the main model when anything but text is attached, or there is nothing", () => {
    const image = { kind: "image", artifactId: "a", name: "x.png" } as unknown as MessageBlock;
    expect(isQuickMessage([...text("O que é isso?"), image])).toBe(false);
    expect(isQuickMessage(undefined)).toBe(false);
    expect(isQuickMessage([])).toBe(false);
    expect(isQuickMessage(text("   "))).toBe(false);
  });

  it("reads an accented action word the same as an unaccented one", () => {
    expect(isQuickMessage(text("Gérar um relatório"))).toBe(false);
  });
});
