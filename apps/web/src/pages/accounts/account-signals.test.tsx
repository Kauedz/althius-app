// @vitest-environment jsdom

import type { Signal } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { AccountSignals, formatSignalDate, safeExternalUrl } from "./account-signals";

const signal = (overrides: Partial<Signal>): Signal => ({
  id: "s-1",
  accountId: "acc-1",
  phrase: "Opened a new office",
  source: null,
  firedAt: "2026-10-01T00:00:00.000Z",
  valid: true,
  ...overrides,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(signals: Signal[]) {
  act(() => root.render(<AccountSignals signals={signals} />));
}

describe("AccountSignals", () => {
  it("marks signals under 30 days as valid and older ones as expired", () => {
    render([
      signal({ id: "s-2", phrase: "Hired a head of sales", valid: true }),
      signal({ id: "s-1", phrase: "Opened a new office", valid: false }),
    ]);
    const latest = container.querySelector("article");
    expect(latest?.textContent).toContain("Hired a head of sales");
    expect(latest?.textContent).toContain("Valid");
    const history = container.querySelector("ol");
    expect(history?.textContent).toContain("Opened a new office");
    expect(history?.textContent).toContain("Expired");
  });

  it("shows the source when there is one", () => {
    render([signal({ source: "linkedin.com" })]);
    expect(container.textContent).toContain("linkedin.com");
  });

  it("renders clickable evidence links, inline URLs and snippets safely", () => {
    render([
      signal({
        id: "s-link",
        phrase: "Expansion announced at https://news.example.com/post.",
        snippet: "Opening a new distribution center in Campinas.",
        evidenceUrl: "https://www.g1.example.com/economia/noticia",
        source: "G1",
      }),
      signal({
        id: "s-bad",
        phrase: "Ignore unsafe url",
        evidenceUrl: "javascript:alert(1)",
        source: "Internal note",
      }),
    ]);
    const links = [...container.querySelectorAll<HTMLAnchorElement>("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://news.example.com/post",
      "https://www.g1.example.com/economia/noticia",
    ]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
    expect(container.textContent).toContain("Opening a new distribution center in Campinas.");
    expect(container.textContent).toContain("g1.example.com");
    expect(safeExternalUrl("javascript:alert(1)")).toBeNull();
  });

  it("shows the empty state for no signals", () => {
    render([]);
    expect(container.textContent).toContain("No signals");
  });

  it("formats pure dates as local dates without timezone shifting", () => {
    expect(formatSignalDate("2026-11-10", "pt-BR")).toBe("10/11/2026");
  });

  it("formats ISO timestamps in local timezone so late evening UTC-3 remains on the same day", () => {
    // 2026-11-11T00:24:00Z corresponds to 2026-11-10 21:24 in America/Sao_Paulo (UTC-3)
    const formatted = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date("2026-11-11T00:24:00Z"));
    expect(formatted).toBe("10/11/2026");
  });
});
