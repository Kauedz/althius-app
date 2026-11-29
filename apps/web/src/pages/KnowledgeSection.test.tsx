// @vitest-environment jsdom

import type { AgentSkillCatalogEntry } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), get: vi.fn() }));
const memoryApi = vi.hoisted(() => ({
  list: vi.fn(async () => []),
  remove: vi.fn(),
  update: vi.fn(),
  save: vi.fn(),
  setVault: vi.fn(),
}));
// One space, so no "Available in" choice appears.
vi.mock("../components/integrations/space-availability", () => ({
  AvailabilityControl: () => null,
  AvailabilityLabel: () => null,
  reachesOtherSpaces: () => false,
  useOwnSpaces: () => [],
}));

vi.mock("../lib/rpc", () => {
  const client = { agentSkills: api, memory: memoryApi };
  return {
    rpc: client,
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
    selectedSpaceId: () => null,
  };
});
vi.mock("../lib/artifact-open", () => ({ downloadArtifactBytes: vi.fn() }));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray) => parts.join("");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});
vi.mock("@althius/ui-web", () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: ({ variant: _variant, ...props }: ComponentProps<"button"> & { variant?: string }) => (
      <button {...props} />
    ),
    Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
    Skeleton: Container,
    Tabs: Container,
    TabsList: Container,
    TabsTrigger: Container,
    TabsContent: Container,
    Badge: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  };
});

import { downloadArtifactBytes } from "../lib/artifact-open";
import { spaceQueries } from "../lib/query";
import {
  AgentSkills,
  isDeveloperSkill,
  KnowledgeSection,
  SpaceKnowledgeSection,
  SpaceMemorySection,
  useLocalizedBuiltinSkill,
} from "./KnowledgeSection";

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
let queryClient = newClient();

afterEach(() => {
  queryClient.clear();
  queryClient = newClient();
});

async function settle() {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function show(root: Root, node: ReactNode) {
  await act(async () =>
    root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>),
  );
  await settle();
}

it("disables skill rows while a completed save is refreshing the catalog", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const skill = {
    id: "skill-fixture",
    name: "greeting",
    description: "Greet politely",
    content: "Hello",
  };
  let finishRefresh!: (value: (typeof skill)[]) => void;
  const refresh = new Promise<(typeof skill)[]>((resolve) => {
    finishRefresh = resolve;
  });
  api.list.mockResolvedValueOnce([skill]).mockReturnValueOnce(refresh);
  api.create.mockResolvedValue(skill);
  api.get.mockResolvedValue(skill);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const button = (text: string) => {
    const found = [...container.querySelectorAll("button")].find((entry) =>
      entry.textContent?.includes(text),
    );
    if (!found) throw new Error(`Missing button: ${text}`);
    return found;
  };
  try {
    await show(root, <AgentSkills />);
    await act(async () => button("New skill").click());
    await act(async () => button("Save").click());
    expect(api.create).toHaveBeenCalledOnce();
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(button("greeting").disabled).toBe(true);
    await act(async () => button("greeting").click());
    expect(api.get).not.toHaveBeenCalled();
    await act(async () => finishRefresh([skill]));
    expect(button("greeting").disabled).toBe(false);
    await act(async () => button("greeting").click());
    expect(container.querySelector("textarea")?.value).toBe("Hello");
  } finally {
    await act(async () => {
      finishRefresh([skill]);
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("badges built-in skills and leaves plugin skills to their plugin", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const catalog: AgentSkillCatalogEntry[] = [
    {
      id: "builtin:Account research",
      name: "Account research",
      description: "Company dossier before outreach: fit, signals, committee, and angle.",
      source: "builtin",
      readOnly: true,
    },
    {
      id: "plugin:mail",
      name: "Triage mail",
      description: "Sort the inbox",
      source: "plugin",
      readOnly: true,
    },
    {
      id: "user-1",
      name: "greeting",
      description: "Greet politely",
      source: "user",
      readOnly: false,
    },
  ];
  api.list.mockReset();
  api.get.mockReset();
  api.list.mockResolvedValueOnce(catalog);
  api.get.mockImplementation(async ({ skillId }: { skillId: string }) => {
    const entry = catalog.find((skill) => skill.id === skillId);
    if (!entry) throw new Error(`Missing skill: ${skillId}`);
    return { ...entry, content: "Steps", createdAt: "", updatedAt: "" };
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const button = (text: string) => {
    const found = [...container.querySelectorAll("button")].find((entry) =>
      entry.textContent?.includes(text),
    );
    if (!found) throw new Error(`Missing button: ${text}`);
    return found;
  };
  try {
    await show(root, <AgentSkills />);
    expect(button("Account research").textContent).toContain("Built-in");
    // Plugin skills are listed by their plugin in the Skills dialog, not one by one here.
    expect(container.textContent).not.toContain("Triage mail");
    expect(button("greeting").textContent).not.toContain("Built-in");
    expect(button("greeting").textContent).not.toContain("Plugin");
    await act(async () => button("Account research").click());
    expect(container.querySelector("textarea")?.readOnly).toBe(true);
    expect(container.textContent).toContain("Built-in");
    expect(button("Close")).toBeTruthy();
    expect(container.textContent).not.toContain("Delete");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("deletes a bot memory document after confirmation but never MEMORY.md", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const doc = (id: string, path: string) => ({
    id,
    scope: "bot" as const,
    botId: "bot-fixture",
    path,
    content: `# ${path}`,
    revision: 1,
    updatedAt: "",
  });
  api.list.mockReset();
  api.list.mockResolvedValue([]);
  memoryApi.list.mockResolvedValueOnce([
    doc("memory-index", "MEMORY.md"),
    doc("memory-project", "projects/retired.md"),
  ] as never);
  memoryApi.remove.mockResolvedValue({ ok: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const button = (text: string) => {
    const found = [...container.querySelectorAll("button")].find((entry) =>
      entry.textContent?.includes(text),
    );
    if (!found) throw new Error(`Missing button: ${text}`);
    return found;
  };
  try {
    await show(root, <KnowledgeSection botId="bot-fixture" />);
    await act(async () => button("MEMORY.md").click());
    expect(container.textContent).not.toContain("Delete");
    await act(async () => button("projects/retired.md").click());
    await act(async () => button("Delete").click());
    expect(memoryApi.remove).not.toHaveBeenCalled();
    await act(async () => button("Confirm delete").click());
    expect(memoryApi.remove).toHaveBeenCalledWith({ documentId: "memory-project" });
    expect(container.textContent).not.toContain("projects/retired.md");
    expect(container.textContent).toContain("MEMORY.md");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("downloads only each row’s saved markdown with its own filename", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const doc = {
    id: "memory-fixture",
    scope: "bot",
    botId: "bot-fixture",
    path: "MEMORY.md",
    content: "Fixture memory",
    revision: 1,
    updatedAt: "",
  };
  memoryApi.list
    .mockReset()
    .mockResolvedValue([
      doc,
      { ...doc, id: "other-fixture", path: "projects/notes.md", content: "Other document" },
    ] as never);
  api.list.mockResolvedValue([]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await show(root, <KnowledgeSection botId="bot-fixture" />);
    const download = container.querySelector<HTMLButtonElement>('[aria-label="Download"]')!;
    expect(download).not.toBeNull();
    expect(download.parentElement?.textContent).toContain("MEMORY.md");
    memoryApi.list.mockResolvedValueOnce([
      { ...doc, content: "Latest saved memory", revision: 2 },
      { ...doc, id: "other-fixture", path: "projects/notes.md", content: "Other document" },
    ] as never);
    await act(async () => download.click());
    expect(memoryApi.list).toHaveBeenCalledTimes(2);
    expect(downloadArtifactBytes).toHaveBeenLastCalledWith(
      "MEMORY.md",
      "text/markdown",
      new TextEncoder().encode("Latest saved memory"),
    );
    const downloads = container.querySelectorAll<HTMLButtonElement>('[aria-label="Download"]');
    await act(async () => downloads[1]!.click());
    expect(downloadArtifactBytes).toHaveBeenLastCalledWith(
      "notes.md",
      "text/markdown",
      new TextEncoder().encode("Other document"),
    );
    expect(container.querySelector("h3")?.textContent).toBe("Memory");
    expect(container.querySelector("textarea")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("hides empty bot memory and limits long lists to five documents", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    memoryApi.list.mockReset().mockResolvedValueOnce([]);
    await show(root, <KnowledgeSection key="empty" botId="fixture" />);
    expect(host.textContent).toBe("");
    memoryApi.list.mockResolvedValueOnce(
      Array.from({ length: 7 }, (_, i) => ({
        id: `doc-${i}`,
        path: `notes/${i}.md`,
        content: "Fixture",
        revision: 1,
        scope: "bot",
        botId: "fixture",
        updatedAt: "",
      })) as never,
    );
    await show(root, <KnowledgeSection key="busy" botId="fixture" />);
    expect(host.textContent).not.toContain("notes/6.md");
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((node) => node.textContent === "Show more")!
        .click(),
    );
    expect(host.textContent).toContain("notes/6.md");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each([" \n", "# Fixture\n\n"])("hides empty memory: %j", async (content) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  memoryApi.list.mockResolvedValueOnce([{ id: "empty", path: "MEMORY.md", content }] as never);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await show(root, <KnowledgeSection botId="fixture" />);
    expect(host.textContent).not.toContain("Memory");
    expect(host.textContent).not.toContain("MEMORY.md");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("keeps the last cleared memory document available to reopen in the session", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const doc = { id: "memory", path: "MEMORY.md", content: "Saved memory", revision: 1 };
  memoryApi.list.mockReset().mockResolvedValueOnce([doc] as never);
  memoryApi.update.mockResolvedValueOnce({ ...doc, content: "", revision: 2 });
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((node) => node.textContent === text)!;
  try {
    await show(root, <KnowledgeSection botId="fixture" />);
    await act(async () => button("MEMORY.md").click());
    await act(async () => {
      const field = host.querySelector("textarea")!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Save").click());
    expect(memoryApi.update).toHaveBeenCalledWith({
      documentId: "memory",
      content: "",
      expectedRevision: 1,
    });
    expect(host.textContent).toContain("MEMORY.md");
    await act(async () => button("MEMORY.md").click());
    expect(host.querySelector("textarea")?.value).toBe("");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each(["missing", "failed"])(
  "does not export cached memory when the current read is %s",
  async (result) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const doc = { id: "memory", path: "MEMORY.md", content: "Cached memory", revision: 1 };
    memoryApi.list.mockReset().mockResolvedValueOnce([doc] as never);
    vi.mocked(downloadArtifactBytes).mockClear();
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await show(root, <KnowledgeSection botId="fixture" />);
      if (result === "missing") memoryApi.list.mockResolvedValueOnce([]);
      else memoryApi.list.mockRejectedValueOnce(new Error("offline"));
      await act(async () =>
        host.querySelector<HTMLButtonElement>('[aria-label="Download"]')!.click(),
      );
      expect(downloadArtifactBytes).not.toHaveBeenCalled();
      expect(host.textContent).toContain("Could not load");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);

it("opens skills from the composer's cached list and saves back into it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const entry = (id: string, name: string): AgentSkillCatalogEntry => ({
    id,
    name,
    description: "",
    source: "user",
    readOnly: false,
  });
  const sharedKey = spaceQueries(null, null).agentSkills.list.queryKey();
  queryClient.setQueryData(sharedKey, [entry("cached", "cached-skill")]);
  let resolveRead: (skills: AgentSkillCatalogEntry[]) => void = () => undefined;
  api.list
    .mockReset()
    .mockImplementationOnce(() => new Promise((resolve) => (resolveRead = resolve)))
    .mockResolvedValueOnce([entry("cached", "cached-skill"), entry("new", "new-skill")]);
  api.create.mockReset().mockResolvedValue(entry("new", "new-skill"));
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((node) => node.textContent?.includes(text));
  try {
    await show(root, <AgentSkills />);
    expect(button("cached-skill")).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(1);
    await act(async () => button("New skill")!.click());
    await act(async () => button("Save")!.click());
    await settle();
    await act(async () => resolveRead([entry("cached", "cached-skill")]));
    await settle();
    expect(button("new-skill")).toBeTruthy();
    expect(queryClient.getQueryData(sharedKey)?.map((skill) => skill.id)).toEqual([
      "cached",
      "new",
    ]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("moves a document into the vault and back, and offers no move for the MEMORY.md index", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const entry = (id: string, path: string) => ({
    id,
    scope: "bot",
    botId: "bot-fixture",
    path,
    content: "x",
    revision: 1,
    updatedAt: "",
  });
  api.list.mockReset();
  api.list.mockResolvedValue([]);
  memoryApi.list.mockResolvedValueOnce([
    entry("index", "MEMORY.md"),
    entry("offer", "offer.md"),
  ] as never);
  memoryApi.setVault.mockResolvedValueOnce(entry("offer", "vault/offer.md"));
  memoryApi.setVault.mockResolvedValueOnce(entry("offer", "offer.md"));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const toggle = () =>
    container.querySelector<HTMLButtonElement>(
      '[aria-label="Add to vault"], [aria-label="Remove from vault"]',
    )!;
  try {
    await show(root, <KnowledgeSection botId="bot-fixture" />);
    expect(container.querySelectorAll('[aria-label="Add to vault"]')).toHaveLength(1);
    await act(async () => toggle().click());
    expect(memoryApi.setVault).toHaveBeenLastCalledWith({ documentId: "offer", vault: true });
    expect(container.textContent).toContain("vault/offer.md");
    expect(toggle().getAttribute("aria-label")).toBe("Remove from vault");
    await act(async () => toggle().click());
    expect(memoryApi.setVault).toHaveBeenLastCalledWith({ documentId: "offer", vault: false });
    expect(toggle().getAttribute("aria-label")).toBe("Add to vault");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("renders space knowledge base cards with seed templates when missing, and saves to vault", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  memoryApi.list.mockReset().mockResolvedValue([]);
  memoryApi.save.mockReset().mockImplementation(async (req) => ({
    id: "saved-icp",
    path: req.path,
    content: req.content,
    revision: 1,
    scope: "user",
    botId: null,
    updatedAt: new Date().toISOString(),
  }));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await show(root, <SpaceKnowledgeSection />);

    // Renders the 6 knowledge cards
    expect(container.querySelector('[data-testid="knowledge-card-icp"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="knowledge-card-personas"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="knowledge-card-offer"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="knowledge-card-cases"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="knowledge-card-objections"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="knowledge-card-tone"]')).toBeTruthy();

    const icpCard = container.querySelector('[data-testid="knowledge-card-icp"]')!;
    expect(icpCard.textContent).toContain("Not configured");

    // Click to expand ICP card
    const expandBtn = icpCard.querySelector("button")!;
    await act(async () => expandBtn.click());

    // Monospace textarea is prefilled with seed template
    const textarea = icpCard.querySelector("textarea")!;
    expect(textarea.value).toContain("# Ideal Customer Profile (ICP)");
    expect(textarea.value).toContain("Industry & Market");

    // Click "Create document"
    const saveBtn = [...icpCard.querySelectorAll("button")].find(
      (b) => b.textContent === "Create document",
    )!;
    await act(async () => saveBtn.click());

    expect(memoryApi.save).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "user",
        path: "vault/icp.md",
        content: expect.stringContaining("# Ideal Customer Profile (ICP)"),
      }),
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("renders existing vault documents with saved content and in-vault badge", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const existingDoc = {
    id: "doc-personas",
    path: "vault/personas.md",
    content: "# Personas\n\n- CEO: signs the contract",
    revision: 2,
    scope: "user" as const,
    botId: null,
    updatedAt: new Date().toISOString(),
  };
  memoryApi.list.mockReset().mockResolvedValue([existingDoc] as never);
  memoryApi.update.mockReset();
  memoryApi.save.mockReset().mockImplementation(async (req) => ({
    ...existingDoc,
    content: req.content,
    revision: 3,
  }));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await show(root, <SpaceKnowledgeSection />);

    const card = container.querySelector('[data-testid="knowledge-card-personas"]')!;
    expect(card.textContent).toContain("In vault");

    const expandBtn = card.querySelector("button")!;
    await act(async () => expandBtn.click());

    const textarea = card.querySelector("textarea")!;
    expect(textarea.value).toBe("# Personas\n\n- CEO: signs the contract");
    expect(card.textContent).toContain("Revision 2");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("SpaceMemorySection excludes space knowledge documents from general notes list", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const docs = [
    {
      id: "doc-icp",
      path: "vault/icp.md",
      content: "# ICP",
      revision: 1,
      scope: "user" as const,
      botId: null,
      updatedAt: "",
    },
    {
      id: "doc-custom",
      path: "notes/project-alpha.md",
      content: "# Alpha notes",
      revision: 1,
      scope: "user" as const,
      botId: null,
      updatedAt: "",
    },
  ];
  memoryApi.list.mockReset().mockResolvedValue(docs as never);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await show(root, <SpaceMemorySection />);

    expect(container.textContent).toContain("notes/project-alpha.md");
    expect(container.textContent).not.toContain("vault/icp.md");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("exports configured space knowledge documents and lets an Editor edit and keeps a Leitor read-only", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const existingIcp = {
    id: "doc-icp",
    path: "vault/icp.md",
    content: "# ICP\n\n- Mid-market SaaS",
    revision: 1,
    scope: "user" as const,
    botId: null,
    updatedAt: new Date().toISOString(),
  };
  memoryApi.list.mockReset().mockResolvedValue([existingIcp] as never);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await show(root, <SpaceKnowledgeSection viewerRole="viewer" />);

    const exportBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="export-space-knowledge"]',
    );
    expect(exportBtn).not.toBeNull();
    await act(async () => exportBtn!.click());
    expect(downloadArtifactBytes).toHaveBeenCalledWith(
      "space-knowledge.md",
      "text/markdown",
      new TextEncoder().encode("<!-- vault/icp.md -->\n# ICP\n\n- Mid-market SaaS\n"),
    );

    const icpCard = container.querySelector('[data-testid="knowledge-card-icp"]')!;
    expect(icpCard.textContent).toContain("Read-only");
    expect(icpCard.textContent).toContain("View");

    const casesCard = container.querySelector('[data-testid="knowledge-card-cases"]')!;
    expect(casesCard.textContent).toContain("Read-only");

    // An Editor (member) edits every card.
    await show(root, <SpaceKnowledgeSection viewerRole="member" />);
    const editorIcp = container.querySelector('[data-testid="knowledge-card-icp"]')!;
    expect(editorIcp.textContent).not.toContain("Read-only");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("identifies developer skills correctly", () => {
  expect(isDeveloperSkill({ name: "Interrogate" })).toBe(true);
  expect(isDeveloperSkill({ id: "builtin:Interrogate", name: "Interrogate" })).toBe(true);
  expect(isDeveloperSkill({ audience: "developer", name: "Custom Tool" })).toBe(true);
  expect(isDeveloperSkill({ id: "builtin:Account research", name: "Account research" })).toBe(
    false,
  );
  expect(isDeveloperSkill({ name: "My Custom Skill" })).toBe(false);
});

it("localizes built-in skills and falls back for user skills", () => {
  const localize = useLocalizedBuiltinSkill();
  const localized = localize({
    id: "builtin:Account research",
    name: "Account research",
    description: "Original description",
    source: "builtin",
  });
  expect(localized.name).toBe("Account research");
  expect(localized.description).toBe(
    "Company dossier before outreach: fit, signals, committee, and angle.",
  );

  const userSkill = localize({
    id: "user-1",
    name: "My Skill",
    description: "User defined",
    source: "user",
  });
  expect(userSkill.name).toBe("My Skill");
  expect(userSkill.description).toBe("User defined");
});

it("hides developer skills like Interrogate from AgentSkills and renders sales skills", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const skills: AgentSkillCatalogEntry[] = [
    {
      id: "builtin:Interrogate",
      name: "Interrogate",
      description: "Diff review",
      source: "builtin",
      readOnly: true,
    },
    {
      id: "builtin:Account research",
      name: "Account research",
      description: "Company dossier before outreach: fit, signals, committee, and angle.",
      source: "builtin",
      readOnly: true,
    },
    {
      id: "user:custom",
      name: "Custom user skill",
      description: "User description",
      source: "user",
      readOnly: false,
    },
  ];

  api.list.mockReset().mockResolvedValue(skills);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    await show(root, <AgentSkills />);
    expect(container.textContent).not.toContain("Interrogate");
    expect(container.textContent).toContain("Account research");
    expect(container.textContent).toContain("Custom user skill");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
