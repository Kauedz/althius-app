// @vitest-environment jsdom

import type { Bot } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/rpc", () => {
  const rpc = {
    voice: { voices: vi.fn(async () => []) },
    models: {
      credentials: vi.fn(async () => []),
      list: vi.fn(async () => []),
    },
    me: vi.fn(async () => ({})),
  };
  return {
    rpc,
    rpcForSpace: () => rpc,
    createSpaceRpc: () => rpc,
    selectedSpaceId: () => null,
  };
});
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("@lingui/core/macro", () => ({
  t: (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, ""),
}));
vi.mock("@althius/ui-web", () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => <button {...props} />,
  Input: (props: ComponentProps<"input">) => <input {...props} />,
  Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
  NativeSelect: (props: ComponentProps<"select">) => <select {...props} />,
  NativeSelectOption: (props: ComponentProps<"option">) => <option {...props} />,
  Switch: ({
    checked,
    onCheckedChange,
    ...props
  }: ComponentProps<"button"> & {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
  }) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange?.(!checked)}
      {...props}
    />
  ),
  Toggle: ({
    pressed: _pressed,
    onPressedChange: _onPressedChange,
    ...props
  }: ComponentProps<"button"> & {
    pressed?: boolean;
    onPressedChange?: (pressed: boolean) => void;
    variant?: string;
  }) => <button type="button" {...props} />,
  Tabs: ({
    value: _value,
    onValueChange: _onValueChange,
    ...props
  }: ComponentProps<"div"> & { value?: string; onValueChange?: (value: string) => void }) => (
    <div {...props} />
  ),
  TabsList: ({ variant: _variant, ...props }: ComponentProps<"div"> & { variant?: string }) => (
    <div role="tablist" {...props} />
  ),
  TabsTrigger: ({ value: _value, ...props }: ComponentProps<"button"> & { value: string }) => (
    <button type="button" role="tab" {...props} />
  ),
  TabsContent: ({ value: _value, ...props }: ComponentProps<"div"> & { value: string }) => (
    <div {...props} />
  ),
}));
vi.mock("../ScratchpadSection", () => ({ ScratchpadSection: () => null }));
vi.mock("../KnowledgeSection", () => ({ KnowledgeSection: () => null }));
vi.mock("./avatar-studio-popover", () => ({ AvatarStudioPopover: () => null }));

import { BotSettings } from "./bot-panel";

const bot = {
  id: "bot-1",
  spaceId: "space-1",
  name: "Ada",
  title: "Helper",
  description: "Helps",
  instructions: "Helps",
  color: "ink",
  notifyOnFinish: true,
  pinned: false,
  sectionId: null,
  archivedAt: null,
  unread: false,
  parentBotId: null,
  memoryScope: null,
  threadId: "thread-1",
  preview: "",
  status: "idle",
  computerMode: "dedicated",
  updatedAt: "2026-09-01T00:00:00.000Z",
  createdAt: "2026-09-01T00:00:00.000Z",
  voiceId: null,
  autoSpeak: false,
  modelProvider: null,
  modelId: null,
  thinkingLevel: null,
  teamChatAmbientEnabled: false,
  teamChatRules: "",
  disabledBuiltinTools: ["remember"],
  webhookConfigured: false,
  spawnKey: null,
} as Bot;

let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  queryClient.clear();
  container.remove();
});

type SavePatch = {
  disabledBuiltinTools?: string[];
  name?: string;
  title?: string;
  fleetManagement?: boolean;
  responseStyle?: "natural" | "concise";
};

function setField(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function renderSettings(onSave: (patch: SavePatch) => Promise<void>, currentBot = bot) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <BotSettings
          focusModel={1}
          bot={currentBot}
          memoryProviderConfigured={false}
          onSave={onSave}
          onExport={async () => undefined}
          onClear={() => undefined}
        />
      </QueryClientProvider>,
    );
  });
  await flush();
}

describe("BotSettings help", () => {
  it("shows the management subtitle without changing the management switch", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave, { ...bot, fleetManagement: false });
    const label = [...container.querySelectorAll("label")].find(
      (entry) => entry.textContent === "Manage the bots it creates",
    );
    const toggle = document.getElementById(label?.htmlFor ?? "");
    const speechToggle = container.querySelector<HTMLButtonElement>('[id$="-auto-speak"]');
    const speechRow = speechToggle?.closest("label");
    expect(speechRow?.htmlFor).toBe(speechToggle?.id);
    expect(speechRow?.firstElementChild?.textContent).toBe("Read replies aloud");
    expect(speechRow?.lastElementChild).toBe(speechToggle);
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector('[aria-label="About Manage the bots it creates"]')).toBeNull();
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => toggle?.click());
    expect(onSave).toHaveBeenCalledWith({ fleetManagement: true });
  });
});

describe("BotSettings response style", () => {
  it("starts on Natural and saves Classic as soon as it is chosen", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave);
    const select = container.querySelector<HTMLSelectElement>('[data-testid="bot-response-style"]');
    expect(select?.value).toBe("natural");
    await act(async () => {
      if (!select) throw new Error("Missing response style");
      select.value = "concise";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
    expect(onSave).toHaveBeenCalledWith({ responseStyle: "concise" });
  });

  it("shows the style the bot already has", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave, { ...bot, responseStyle: "concise" });
    const select = container.querySelector<HTMLSelectElement>('[data-testid="bot-response-style"]');
    expect(select?.value).toBe("concise");
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("BotSettings disabled tools", () => {
  const toolSwitch = (name: string) =>
    container.querySelector<HTMLButtonElement>(`button[role="switch"][id$="-${name}"]`);
  const isOff = (name: string) => toolSwitch(name)?.getAttribute("aria-checked") === "false";
  async function flip(name: string) {
    const control = toolSwitch(name);
    if (!control) throw new Error(`Missing switch for ${name}`);
    await act(async () => {
      control.click();
    });
    await flush();
  }

  it("omits the disabled-tool list from an unrelated save", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave);

    const save = [...container.querySelectorAll("button")].find(
      (button) => button.getAttribute("role") === "switch" && button.id.endsWith("-notify-finish"),
    );
    if (!save) throw new Error("Missing save button");
    await act(async () => {
      save.click();
    });
    await flush();

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]).not.toHaveProperty("disabledBuiltinTools");
  });

  it("groups the tools by category, in words, with a switch each", async () => {
    await renderSettings(vi.fn(async () => undefined));
    const groups = [...container.querySelectorAll("details > summary")].map(
      (summary) => summary.firstElementChild?.textContent,
    );
    expect(groups).toContain("Prospecting");
    expect(groups).toContain("Accounts and contacts");
    expect(container.textContent).toContain("Find companies");
    expect(container.textContent).not.toContain("discovery_search");
    // The bot's own plumbing and what the product does not offer are not listed.
    expect(toolSwitch("shell")).toBeNull();
    expect(toolSwitch("ask_user")).toBeNull();
    expect(isOff("remember")).toBe(true);
    expect(isOff("web_search")).toBe(false);
  });

  it("lists the tools for managing bots only for a bot that can manage them", async () => {
    await renderSettings(
      vi.fn(async () => undefined),
      { ...bot, fleetManagement: false },
    );
    expect(toolSwitch("create_group")).toBeNull();
    await renderSettings(
      vi.fn(async () => undefined),
      { ...bot, fleetManagement: true },
    );
    expect(toolSwitch("create_group")).not.toBeNull();
  });

  it("sends the disabled-tool list when that list changes", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave);
    await flip("remember");
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ disabledBuiltinTools: [] }));
  });

  it("uses a refreshed server list for the next change", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave);
    await renderSettings(onSave, { ...bot, disabledBuiltinTools: ["web_fetch"] });
    expect(isOff("remember")).toBe(false);
    expect(isOff("web_fetch")).toBe(true);
    await flip("web_search");
    expect(onSave.mock.calls[0]?.[0].disabledBuiltinTools).toEqual(["web_fetch", "web_search"]);
    await flip("web_fetch");
    expect(onSave.mock.calls[1]?.[0].disabledBuiltinTools).toEqual(["web_search"]);
  });

  it("keeps what is stored for a tool that is not listed", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave, { ...bot, disabledBuiltinTools: ["shell", "remember"] });
    await flip("remember");
    expect(onSave.mock.calls[0]?.[0].disabledBuiltinTools).toEqual(["shell"]);
  });

  it.each([false, true])(
    "rebases a refresh during an in-flight save (reject: %s)",
    async (reject) => {
      let release: (() => void) | undefined;
      const onSave = vi
        .fn<(patch: SavePatch) => Promise<void>>()
        .mockImplementationOnce(async () => {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          if (reject) throw new Error("Network failed");
        })
        .mockResolvedValue(undefined);
      await renderSettings(onSave);
      await flip("web_search");
      await renderSettings(onSave, { ...bot, disabledBuiltinTools: ["web_fetch"] });
      await act(async () => {
        release?.();
      });
      await flush();
      expect(isOff("remember")).toBe(false);
      expect(isOff("web_fetch")).toBe(true);
      if (reject) {
        expect(isOff("web_search")).toBe(false);
        await flip("web_search");
      }
      expect(onSave.mock.calls[1]?.[0].disabledBuiltinTools).toEqual(["web_fetch", "web_search"]);
      expect(isOff("web_search")).toBe(true);
    },
  );

  it("rebases queued edits and a removal on a refresh during a save", async () => {
    let release: (() => void) | undefined;
    const onSave = vi
      .fn<(patch: SavePatch) => Promise<void>>()
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      })
      .mockResolvedValue(undefined);
    await renderSettings(onSave);
    await flip("remember");
    await flip("web_search");
    await renderSettings(onSave, { ...bot, disabledBuiltinTools: ["remember", "web_fetch"] });
    await act(async () => {
      release?.();
    });
    await flush();
    expect(onSave.mock.calls.map(([patch]) => patch.disabledBuiltinTools)).toEqual([
      [],
      ["web_fetch"],
      ["web_fetch", "web_search"],
    ]);
    expect(isOff("remember")).toBe(false);
    expect(isOff("web_fetch")).toBe(true);
    expect(isOff("web_search")).toBe(true);
  });

  it("reconciles a fresh server list even when it matches the opening value", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
    await renderSettings(onSave);
    await flip("remember");
    expect(isOff("remember")).toBe(false);
    await renderSettings(onSave, { ...bot, disabledBuiltinTools: ["remember"] });
    expect(isOff("remember")).toBe(true);
    await flip("web_search");
    expect(onSave.mock.calls[1]?.[0].disabledBuiltinTools).toEqual(["remember", "web_search"]);
  });

  it("drops a failed change so the same tool can be switched again", async () => {
    let fail = true;
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => {
      if (fail) throw new Error("Network failed");
    });
    await renderSettings(onSave);

    await flip("web_search");

    expect(container.textContent).toContain("Network failed");
    expect(isOff("remember")).toBe(true);
    expect(isOff("web_search")).toBe(false);

    fail = false;
    await flip("web_search");

    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ disabledBuiltinTools: ["remember", "web_search"] }),
    );
    expect(isOff("web_search")).toBe(true);
    expect(container.textContent).not.toContain("Network failed");
  });

  it("restores a tool when turning it back on fails", async () => {
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => {
      throw new Error("Network failed");
    });
    await renderSettings(onSave);

    await flip("remember");

    expect(container.textContent).toContain("Network failed");
    expect(isOff("remember")).toBe(true);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ disabledBuiltinTools: [] }));
  });

  it("keeps a newer change when an earlier save fails", async () => {
    let releaseFirst: (() => void) | undefined;
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async (patch) => {
      const tools = patch.disabledBuiltinTools ?? [];
      if (tools.includes("web_search") && !tools.includes("web_fetch")) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
        throw new Error("Network failed");
      }
    });
    await renderSettings(onSave);

    await flip("web_search");
    expect(releaseFirst).toBeTypeOf("function");
    await flip("web_fetch");

    expect(isOff("web_search")).toBe(true);
    expect(isOff("web_fetch")).toBe(true);

    await act(async () => {
      releaseFirst?.();
    });
    await flush();
    await flush();

    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        disabledBuiltinTools: ["remember", "web_search", "web_fetch"],
      }),
    );
    expect(isOff("web_search")).toBe(true);
    expect(isOff("web_fetch")).toBe(true);
    expect(container.textContent).not.toContain("Network failed");
  });

  it("returns to the last saved list when a later change also fails", async () => {
    let releaseFirst: (() => void) | undefined;
    const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async (patch) => {
      const tools = patch.disabledBuiltinTools ?? [];
      if (tools.includes("web_search") && !tools.includes("web_fetch")) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      throw new Error("Network failed");
    });
    await renderSettings(onSave);

    await flip("web_search");
    await flip("web_fetch");
    await act(async () => {
      releaseFirst?.();
    });
    await flush();
    await flush();

    expect(container.textContent).toContain("Network failed");
    expect(isOff("remember")).toBe(true);
    expect(isOff("web_search")).toBe(false);
    expect(isOff("web_fetch")).toBe(false);
  });
});

it("omits projected identity values on unrelated saves but commits explicit inline edits", async () => {
  const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
  await renderSettings(onSave, { ...bot, name: "Бот" });
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[id$="-notify-finish"]')!.click(),
  );
  expect(onSave.mock.calls[0]?.[0]).not.toHaveProperty("name");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[aria-label="Edit name"]')!.click(),
  );
  const input = container.querySelector<HTMLInputElement>('[aria-label="Name"]')!;
  await act(async () => setField(input, "SupportBot2026"));
  await act(async () =>
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
  expect(onSave.mock.calls[1]?.[0]).toMatchObject({ name: "SupportBot2026" });
});

it("uses section headings without repeating notification or model row labels", async () => {
  await renderSettings(vi.fn(async () => undefined));
  const heading = [...container.querySelectorAll("h3")].find(
    (node) => node.textContent === "Notifications",
  );
  expect(heading).toBeDefined();
  expect(heading?.className).toContain("label-brand");
  const notification = container.querySelector('label[id$="-notify-finish-label"]');
  expect(notification?.textContent?.trim()).toBe("When it finishes or needs input");
  const model = container.querySelector('label[for$="-model"]');
  expect(model?.className).toBe("sr-only");
});

it("keeps cross-space communication off until explicitly enabled", async () => {
  const onSave = vi.fn<(patch: SavePatch) => Promise<void>>(async () => undefined);
  await renderSettings(onSave);
  const toggle = container.querySelector<HTMLButtonElement>('[id$="-cross-space"]');
  expect(toggle?.getAttribute("aria-checked")).toBe("false");
  await act(async () => toggle?.click());
  await flush();
  expect(onSave).toHaveBeenCalledWith({ crossSpaceCommunication: true });
});
