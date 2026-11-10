// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  capabilities: { list: vi.fn() },
  marketplace: { catalog: vi.fn() },
}));
vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children: ReactNode }) => children,
    Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});
vi.mock("../../pages/KnowledgeSection", () => ({
  AgentSkills: () => <div data-testid="agent-skills" />,
}));

import { SkillsDialog } from "./skills-dialog";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  api.capabilities.list.mockReset();
  api.marketplace.catalog.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SkillsDialog onClose={() => undefined} />
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
}

describe("SkillsDialog", () => {
  it("is for your skills: made here, with nothing to browse or import", async () => {
    api.capabilities.list.mockResolvedValue([]);
    await mount();
    const text = document.body.textContent ?? "";
    expect(text).toContain("Your skills");
    expect(document.body.querySelector('[data-testid="agent-skills"]')).not.toBeNull();
    expect(text).not.toContain("Browse");
    expect(text).not.toContain("From GitHub");
    expect(document.body.querySelector('input[aria-label="Search skills"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="skill-packs"]')).toBeNull();
    expect(api.marketplace.catalog).not.toHaveBeenCalled();
  });

  it("shows the Plugins section only when a plugin with skills was already installed", async () => {
    api.capabilities.list.mockResolvedValue([
      {
        id: "i-1",
        kind: "plugin",
        name: "review-kit",
        source: "https://github.com/acme/review-kit",
        version: "a".repeat(40),
        config: {
          format: "cursor",
          name: "review-kit",
          version: null,
          description: "",
          author: null,
          homepage: null,
          repository: null,
          license: null,
          keywords: [],
          resolvedSha: "a".repeat(40),
          digest: `sha256:${"b".repeat(64)}`,
          skills: [{ name: "review", description: "" }],
          mcpServers: [],
          skipped: [],
          parts: ["skills"],
        },
      },
    ]);
    await mount();
    const sets = document.body.querySelectorAll('[data-testid="plugin-skill-set"]');
    expect(sets).toHaveLength(1);
    expect(sets[0]?.textContent).toContain("review-kit");
    expect(sets[0]?.textContent).toContain("1 skill");
  });
});
