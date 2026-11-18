// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => ({
  artifacts: {
    previewTable: vi.fn(),
  },
}));

vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    artifacts: {
      previewTable: {
        queryOptions: ({ input }: { input: { artifactId: string; sheet?: string } }) => ({
          queryKey: ["artifacts", "previewTable", input.artifactId, input.sheet ?? ""],
          queryFn: () => rpcMock.artifacts.previewTable(input),
        }),
      },
    },
  }),
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { SpreadsheetPreview } from "./SpreadsheetPreview";

let queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(() => {
  queryClient.clear();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  rpcMock.artifacts.previewTable.mockReset();
  vi.unstubAllGlobals();
});

it("renders spreadsheet headers, rows, sheet tabs, and truncation banner", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpcMock.artifacts.previewTable
    .mockResolvedValueOnce({
      sheets: ["Pipeline", "Resumo"],
      activeSheet: "Pipeline",
      headers: ["Company", "Revenue"],
      rows: [["Acme", "100"]],
      totalRows: 250,
      truncated: true,
    })
    .mockResolvedValueOnce({
      sheets: ["Pipeline", "Resumo"],
      activeSheet: "Resumo",
      headers: ["Total"],
      rows: [["999"]],
      totalRows: 1,
      truncated: false,
    });

  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <SpreadsheetPreview artifactId="art-1" />
        </QueryClientProvider>,
      );
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(host.textContent).toContain("Company");
    expect(host.textContent).toContain("Acme");
    expect(host.textContent).toContain("250");

    const resumoTab = host.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1];
    expect(resumoTab?.textContent).toBe("Resumo");
    await act(async () => resumoTab?.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(rpcMock.artifacts.previewTable).toHaveBeenLastCalledWith({
      artifactId: "art-1",
      sheet: "Resumo",
    });
    expect(host.textContent).toContain("999");
  } finally {
    await act(async () => root.unmount());
  }
});
