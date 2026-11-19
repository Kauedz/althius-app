// @vitest-environment jsdom
import type { CreditLedgerItem } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CreditLedgerCard } from "./CreditLedgerCard";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (strings: TemplateStringsArray | string, ...values: unknown[]) => {
      if (typeof strings === "string") return strings;
      return strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
    },
    i18n: { locale: "en" },
  }),
}));

vi.mock("@althius/ui-web", async () => {
  const { createElement } = await import("react");
  return {
    Button: ({
      children,
      onClick,
      disabled,
      ...props
    }: {
      children?: ReactNode;
      onClick?: () => void;
      disabled?: boolean;
    } & Record<string, unknown>) =>
      createElement("button", { onClick, disabled, ...props }, children),
  };
});

vi.mock("@althius/ui-web/components/ui/table", async () => {
  const { createElement } = await import("react");
  const tag =
    (name: string) =>
    ({ children, ...props }: { children?: ReactNode }) =>
      createElement(name, props as object, children);
  return {
    Table: tag("table"),
    TableBody: tag("tbody"),
    TableCell: tag("td"),
    TableHead: tag("th"),
    TableHeader: tag("thead"),
    TableRow: tag("tr"),
  };
});

const items: CreditLedgerItem[] = [
  {
    id: "a",
    at: "2026-11-19T12:00:00.000Z",
    kind: "enrichment",
    description: "enrich.person",
    credits: -3,
    botId: "bot-1",
    botName: "Scout",
  },
  {
    id: "b",
    at: "2026-11-18T10:30:00.000Z",
    kind: "grant",
    description: "grant",
    credits: 50,
  },
];

function renderCard(
  props: Partial<Parameters<typeof CreditLedgerCard>[0]> & { onLoadMore?: () => void } = {},
) {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onLoadMore = props.onLoadMore ?? vi.fn();
  const view = {
    items: props.items ?? items,
    nextCursor: props.nextCursor ?? null,
    isLoading: props.isLoading ?? false,
    isError: props.isError ?? false,
    isFetchingNextPage: props.isFetchingNextPage ?? false,
  };
  const render = async () => {
    await act(async () => root.render(<CreditLedgerCard {...view} onLoadMore={onLoadMore} />));
  };
  return { host, root, onLoadMore, render };
}

it("renders rows with description, bot name and signed credits", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { host, root, render } = renderCard();
  try {
    await render();
    expect(host.querySelector('[data-testid="credit-ledger"]')).not.toBeNull();
    const cells = [...host.querySelectorAll("tbody tr")].map((row) =>
      [...row.querySelectorAll("td")].map((cell) => cell.textContent),
    );
    expect(cells).toHaveLength(2);
    expect(cells[0]).toEqual([expect.any(String), "Person enrichment", "Scout", "-3"]);
    expect(cells[1]).toEqual([expect.any(String), "Credit top-up", "", "+50"]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows the empty state when there are no movements", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { host, root, render } = renderCard({ items: [] });
  try {
    await render();
    expect(host.textContent).toContain("No credit movements yet.");
    expect(host.querySelector("table")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows Load more only when there is a next page and calls onLoadMore", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const withoutMore = renderCard({ nextCursor: null });
  try {
    await withoutMore.render();
    expect(
      [...withoutMore.host.querySelectorAll("button")].map((b) => b.textContent),
    ).not.toContain("Load more");
  } finally {
    await act(async () => withoutMore.root.unmount());
  }

  const onLoadMore = vi.fn();
  const withMore = renderCard({ nextCursor: "v1.cursor", onLoadMore });
  try {
    await withMore.render();
    const button = [...withMore.host.querySelectorAll("button")].find(
      (item) => item.textContent === "Load more",
    );
    expect(button).toBeDefined();
    await act(async () => button?.click());
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => withMore.root.unmount());
    vi.unstubAllGlobals();
  }
});
