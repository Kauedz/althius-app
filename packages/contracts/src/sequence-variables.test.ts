import { describe, expect, it } from "vitest";
import {
  missingVariables,
  renderSequenceText,
  SEQUENCE_VARIABLES,
  segmentSequenceText,
  variableValue,
} from "./sequence-variables.js";

const data = {
  account: { name: "Acme Cargas", segment: "Logística", domain: "acme.example" },
  contact: { name: "Marina Costa", role: "Head de Receita", email: "marina@acme.example" },
  sender: { name: "Ana Lima" },
};

describe("SEQUENCE_VARIABLES", () => {
  it("lists the nine variables the editor offers, with their token and group", () => {
    expect(SEQUENCE_VARIABLES.map((variable) => variable.token)).toEqual([
      "{{primeiro_nome}}",
      "{{nome}}",
      "{{cargo}}",
      "{{empresa}}",
      "{{conta.nome}}",
      "{{conta.segmento}}",
      "{{contato.primeiro_nome}}",
      "{{contato.cargo}}",
      "{{remetente.nome}}",
    ]);
    expect(new Set(SEQUENCE_VARIABLES.map((variable) => variable.group))).toEqual(
      new Set(["contact", "account", "sender"]),
    );
  });

  it("gives every listed variable a value when the data is complete", () => {
    for (const variable of SEQUENCE_VARIABLES) {
      expect(variableValue(variable.name, data), variable.name).not.toBeNull();
    }
  });
});

describe("variableValue", () => {
  it("reads the contact, the account and the sender", () => {
    expect(variableValue("primeiro_nome", data)).toBe("Marina");
    expect(variableValue("contato.primeiro_nome", data)).toBe("Marina");
    expect(variableValue("nome", data)).toBe("Marina Costa");
    expect(variableValue("sobrenome", data)).toBe("Costa");
    expect(variableValue("cargo", data)).toBe("Head de Receita");
    expect(variableValue("empresa", data)).toBe("Acme Cargas");
    expect(variableValue("conta.segmento", data)).toBe("Logística");
    expect(variableValue("remetente.nome", data)).toBe("Ana Lima");
  });

  it("ignores the case of the name", () => {
    expect(variableValue("NOME", data)).toBe("Marina Costa");
    expect(variableValue("Conta.Nome", data)).toBe("Acme Cargas");
  });

  it("is null for an unknown name and for a value that is missing or blank", () => {
    expect(variableValue("foo", data)).toBeNull();
    expect(
      variableValue("conta.segmento", { ...data, account: { name: "Acme", segment: null } }),
    ).toBeNull();
    expect(variableValue("nome", { ...data, contact: { name: "   " } })).toBeNull();
    expect(variableValue("remetente.nome", {})).toBeNull();
  });
});

describe("renderSequenceText", () => {
  it("fills every variable, with or without spaces inside the braces", () => {
    expect(renderSequenceText("Oi {{ primeiro_nome }}, vi a {{empresa}}.", data)).toBe(
      "Oi Marina, vi a Acme Cargas.",
    );
  });

  it("leaves a text without variables as it is", () => {
    expect(renderSequenceText("Olá, tudo bem?", data)).toBe("Olá, tudo bem?");
  });

  it("leaves a variable without a value in place, for the caller to have checked first", () => {
    expect(renderSequenceText("Setor {{conta.segmento}}", { account: { name: "Acme" } })).toBe(
      "Setor {{conta.segmento}}",
    );
  });
});

describe("missingVariables", () => {
  it("names each variable that would stay empty once, in the order it appears", () => {
    const partial = { ...data, contact: { name: "Marina Costa" }, account: { name: "Acme" } };
    expect(missingVariables("{{Cargo}} {{conta.segmento}} {{cargo}} {{foo}}", partial)).toEqual([
      "cargo",
      "conta.segmento",
      "foo",
    ]);
  });

  it("is empty when everything resolves", () => {
    expect(missingVariables("Oi {{primeiro_nome}}", data)).toEqual([]);
  });
});

describe("segmentSequenceText", () => {
  it("splits a text into plain parts, filled variables and missing ones", () => {
    const partial = { ...data, account: { name: "Acme", segment: null } };
    expect(segmentSequenceText("Hi {{primeiro_nome}} at {{conta.segmento}}!", partial)).toEqual([
      { kind: "text", text: "Hi " },
      { kind: "value", text: "Marina" },
      { kind: "text", text: " at " },
      { kind: "missing", text: "{{conta.segmento}}" },
      { kind: "text", text: "!" },
    ]);
  });

  it("has no empty parts for variables side by side or at the ends", () => {
    expect(segmentSequenceText("{{primeiro_nome}}{{empresa}}", data)).toEqual([
      { kind: "value", text: "Marina" },
      { kind: "value", text: "Acme Cargas" },
    ]);
    expect(segmentSequenceText("", data)).toEqual([]);
  });
});
