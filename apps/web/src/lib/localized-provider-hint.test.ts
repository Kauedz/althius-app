import { describe, expect, it, vi } from "vitest";
import { neutralProductLabel } from "./localized-provider-hint";

vi.mock("@lingui/core/macro", () => ({
  t: (strings: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in strings
      ? strings.message
      : strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
}));

describe("neutralProductLabel", () => {
  it("maps known default models to neutral default tier", () => {
    expect(neutralProductLabel("gpt-5.6-luna")).toBe("Orb — default");
    expect(neutralProductLabel("gpt-6-luna")).toBe("Orb — default");
    expect(neutralProductLabel("openai/gpt-oss-120b")).toBe("Orb — default");
    expect(neutralProductLabel("claude-sonnet-5")).toBe("Orb — default");
  });

  it("maps fast models to neutral fast tier", () => {
    expect(neutralProductLabel("gemini-3.8-flash")).toBe("Orb — fast");
    expect(neutralProductLabel("claude-haiku-5-5")).toBe("Orb — fast");
    expect(neutralProductLabel("gpt-5.6-mini")).toBe("Orb — fast");
  });

  it("maps reasoning models to neutral reasoning tier", () => {
    expect(neutralProductLabel("gpt-5.3-codex-spark")).toBe("Orb — reasoning");
    expect(neutralProductLabel("o1-preview")).toBe("Orb — reasoning");
    expect(neutralProductLabel("deepseek-r1")).toBe("Orb — reasoning");
  });

  it("maps voice providers to Orb voice", () => {
    expect(neutralProductLabel("elevenlabs")).toBe("Orb voice");
    expect(neutralProductLabel("cartesia")).toBe("Orb voice");
    expect(neutralProductLabel("fish-audio")).toBe("Orb voice");
    expect(neutralProductLabel("elevenlabs", "voice")).toBe("Orb voice");
    expect(neutralProductLabel("openai-compatible", "voice")).toBe("Self-hosted voice");
  });

  it("maps known providers to Orb", () => {
    expect(neutralProductLabel("openai-codex")).toBe("Orb");
    expect(neutralProductLabel("groq")).toBe("Orb");
    expect(neutralProductLabel("anthropic")).toBe("Orb");
    expect(neutralProductLabel("google")).toBe("Orb");
  });

  it("returns generic Orb for unknown IDs and never reveals raw ID", () => {
    expect(neutralProductLabel("some-internal-unrecognized-model")).toBe("Orb");
    expect(neutralProductLabel("unlisted-vendor-key")).toBe("Orb");
    expect(neutralProductLabel(null)).toBe("Orb");
    expect(neutralProductLabel(undefined)).toBe("Orb");
    expect(neutralProductLabel("")).toBe("Orb");
  });
});
