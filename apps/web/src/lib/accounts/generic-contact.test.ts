import { describe, expect, it } from "vitest";
import { isGenericContact, isGenericContactEmail, isGenericContactName } from "./generic-contact";

describe("isGenericContactName", () => {
  it("recognizes exact generic names", () => {
    expect(isGenericContactName("Atendimento")).toBe(true);
    expect(isGenericContactName("Contato comercial")).toBe(true);
    expect(isGenericContactName("Comercial")).toBe(true);
    expect(isGenericContactName("SAC")).toBe(true);
    expect(isGenericContactName("Suporte")).toBe(true);
    expect(isGenericContactName("Vendas")).toBe(true);
    expect(isGenericContactName("Contato")).toBe(true);
  });

  it("recognizes generic names with dashes, colons or spaces", () => {
    expect(isGenericContactName("Atendimento — Central")).toBe(true);
    expect(isGenericContactName("Contato comercial - Acme")).toBe(true);
    expect(isGenericContactName("SAC — Suporte ao Cliente")).toBe(true);
    expect(isGenericContactName("Vendas: Novos Clientes")).toBe(true);
    expect(isGenericContactName("Suporte Técnico")).toBe(true);
    expect(isGenericContactName("Comercial / Vendas")).toBe(true);
  });

  it("is case-insensitive and trims whitespace", () => {
    expect(isGenericContactName("  atendimento  ")).toBe(true);
    expect(isGenericContactName("sac")).toBe(true);
    expect(isGenericContactName("VENDAS — GERAL")).toBe(true);
  });

  it("does not flag real person names containing generic words", () => {
    expect(isGenericContactName("Rita Souza")).toBe(false);
    expect(isGenericContactName("Carlos Comercial")).toBe(false);
    expect(isGenericContactName("Sacramento de Oliveira")).toBe(false);
    expect(isGenericContactName("Ana Atendimento")).toBe(false);
    expect(isGenericContactName("Vanda Silva")).toBe(false);
    expect(isGenericContactName("")).toBe(false);
  });
});

describe("isGenericContactEmail", () => {
  it("recognizes generic email prefixes", () => {
    expect(isGenericContactEmail("contato@exemplo.com.br")).toBe(true);
    expect(isGenericContactEmail("vendas@empresa.com")).toBe(true);
    expect(isGenericContactEmail("sac@empresa.com.br")).toBe(true);
    expect(isGenericContactEmail("comercial@empresa.com")).toBe(true);
    expect(isGenericContactEmail("atendimento@loja.com")).toBe(true);
    expect(isGenericContactEmail("suporte@empresa.com")).toBe(true);
  });

  it("rejects personal emails", () => {
    expect(isGenericContactEmail("rita@exemplo.com.br")).toBe(false);
    expect(isGenericContactEmail("carlos.vendas@empresa.com")).toBe(false);
    expect(isGenericContactEmail(null)).toBe(false);
    expect(isGenericContactEmail(undefined)).toBe(false);
    expect(isGenericContactEmail("")).toBe(false);
  });
});

describe("isGenericContact", () => {
  it("identifies a contact as generic by name or email", () => {
    expect(isGenericContact({ name: "Atendimento — Suporte", email: "rita@exemplo.com.br" })).toBe(
      true,
    );
    expect(isGenericContact({ name: "Rita Souza", email: "contato@exemplo.com.br" })).toBe(true);
    expect(isGenericContact({ name: "Rita Souza", email: "rita@exemplo.com.br" })).toBe(false);
  });
});
