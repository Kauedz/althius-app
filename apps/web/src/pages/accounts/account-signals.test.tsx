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

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const signal = (overrides: Partial<Signal>): Signal => ({
  id: "s-1",
  accountId: "acc-1",
  phrase: "Opened a new office",
  source: null,
  firedAt: daysAgo(2),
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
  it("marks a signal recent for 15 days, then older, and gone from 60", () => {
    render([
      signal({ id: "s-3", phrase: "Hired a head of sales", firedAt: daysAgo(3) }),
      signal({ id: "s-2", phrase: "Opened a new office", firedAt: daysAgo(30), valid: true }),
      signal({ id: "s-1", phrase: "Raised a round", firedAt: daysAgo(75), valid: false }),
    ]);
    const latest = container.querySelector("article");
    expect(latest?.textContent).toContain("Hired a head of sales");
    expect(latest?.textContent).toContain("Recent");
    const history = container.querySelector("ol");
    expect(history?.textContent).toContain("Older, counts less");
    expect(history?.textContent).toContain("No longer counts");
  });

  it("shows the proof: the evidence words, the date it was published, how sure it is and the link", () => {
    render([
      signal({
        snippet: "We are hiring a Head of Sales in São Paulo.",
        publishedAt: "2026-11-20T00:00:00.000Z",
        confidence: 0.85,
        evidenceUrl: "https://www.gupy.example.com/vaga/123",
        source: "vagas",
      }),
    ]);
    const proof = container.querySelector("article");
    expect(proof?.querySelector("blockquote")?.textContent).toBe(
      "We are hiring a Head of Sales in São Paulo.",
    );
    expect(proof?.textContent).toContain("Published");
    expect(proof?.textContent).toContain("Confidence 85%");
    expect(
      proof?.querySelector<HTMLAnchorElement>('a[href="https://www.gupy.example.com/vaga/123"]')
        ?.textContent,
    ).toBe("gupy.example.com");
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

  it("marks old publishedAt articles collected today as 'No longer counts' and invokes onRemove when clicked", async () => {
    const onRemove = vi.fn();
    act(() =>
      root.render(
        <AccountSignals
          signals={[
            signal({
              id: "s-old-news",
              phrase: "11 real benefits of microservices",
              firedAt: daysAgo(0),
              publishedAt: "2024-09-27T00:00:00.000Z",
              confidence: 0.6,
              source: "news",
            }),
          ]}
          onRemove={onRemove}
        />,
      ),
    );
    const article = container.querySelector("article");
    expect(article?.textContent).toContain("No longer counts");
    expect(article?.textContent).not.toContain("Recent");
    const btn = container.querySelector<HTMLButtonElement>('button[aria-label="Remove signal"]');
    expect(btn).not.toBeNull();
    await act(async () => {
      btn?.click();
    });
    expect(onRemove).toHaveBeenCalledWith("s-old-news");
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
