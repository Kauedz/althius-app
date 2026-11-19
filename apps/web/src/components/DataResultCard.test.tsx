// @vitest-environment jsdom

import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchArtifactBytes = vi.hoisted(() => vi.fn());

vi.mock("../lib/artifact-open", () => ({
  fetchArtifactBytes,
}));

vi.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }: { to: string; children: ReactNode } & ComponentProps<"a">) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, part, idx) => acc + part + (values[idx] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@althius/ui-web", () => ({
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  BrandPulse: () => <span data-testid="brand-pulse" />,
  Button: ({
    render,
    nativeButton: _nb,
    size: _s,
    variant: _v,
    children,
  }: {
    render?: ReactNode;
    nativeButton?: boolean;
    size?: string;
    variant?: string;
    children: ReactNode;
  }) =>
    render ? (
      <>
        {render}
        {children}
      </>
    ) : (
      <button type="button">{children}</button>
    ),
  Card: ({ children, ...props }: ComponentProps<"div">) => <div {...props}>{children}</div>,
  Spinner: () => <span data-testid="spinner" />,
}));

import { DataResultCard } from "./DataResultCard";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchArtifactBytes.mockReset();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("DataResultCard (F4)", () => {
  it("renders a bounded table with Truncated badge and Open link", async () => {
    const payload = {
      version: 1,
      title: "Qualified Leads",
      kind: "table",
      columns: [
        { name: "company", type: "VARCHAR" },
        { name: "mrr", type: "DOUBLE" },
      ],
      rows: [{ company: "Açaí Tech", mrr: 1250.5 }],
      totalRows: 1200,
      truncated: true,
    };
    fetchArtifactBytes.mockResolvedValue(new TextEncoder().encode(JSON.stringify(payload)));

    await act(async () => {
      root.render(
        <DataResultCard
          target={{ botId: "b1" }}
          artifactId="art-1"
          name="qualified-leads.althius-data.json"
        />,
      );
    });
    await flush();

    const card = container.querySelector('[data-testid="data-result-card"]')!;
    expect(card.textContent).toContain("Qualified Leads");
    expect(card.textContent).toContain("Truncated");
    expect(card.textContent).toContain("Açaí Tech");
    expect(card.querySelector('a[href="/app/artifacts/art-1"]')).not.toBeNull();
  });

  it("renders pure SVG chart for chart payload", async () => {
    const payload = {
      version: 1,
      title: "Pipeline by Stage",
      kind: "chart",
      columns: [
        { name: "stage", type: "VARCHAR" },
        { name: "count", type: "BIGINT" },
      ],
      rows: [
        { stage: "new", count: 10 },
        { stage: "won", count: 4 },
      ],
      totalRows: 2,
      truncated: false,
      chart: { type: "bar", x: "stage", y: "count" },
    };
    fetchArtifactBytes.mockResolvedValue(new TextEncoder().encode(JSON.stringify(payload)));

    await act(async () => {
      root.render(
        <DataResultCard
          target={{ botId: "b1" }}
          artifactId="art-2"
          name="pipeline.althius-data.json"
        />,
      );
    });
    await flush();

    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.querySelectorAll("rect").length).toBeGreaterThanOrEqual(2);
  });
});
