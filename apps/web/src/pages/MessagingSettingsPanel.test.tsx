// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const messaging = vi.hoisted(() => ({
  status: vi.fn(),
  installations: {
    list: vi.fn(async () => ({ available: false, installations: [] })),
    start: vi.fn(),
    remove: vi.fn(),
  },
  channels: { list: vi.fn(async () => []), respond: vi.fn(), leave: vi.fn() },
  connections: { list: vi.fn(async () => []), respond: vi.fn(), revoke: vi.fn() },
  identities: { unlink: vi.fn() },
  whatsappLine: {
    get: vi.fn(async () => ({ canConfigure: false, connected: false })),
    remove: vi.fn(async () => ({ ok: true })),
  },
  telegramSetup: {
    get: vi.fn(async () => ({ canConfigure: false, configured: false })),
    save: vi.fn(async () => ({ ok: true })),
    remove: vi.fn(async () => ({ ok: true })),
  },
  link: {
    start: vi.fn(async () => ({
      code: "ABCD-2345",
      expiresAt: new Date(Date.now() + 20_000).toISOString(),
    })),
  },
}));

const api = vi.hoisted(() => ({
  messaging,
  bots: { list: vi.fn(async () => [{ id: "bot-1", name: "Chief" }]) },
  spaces: { list: vi.fn(async () => ({ current: { externalConversations: [] } })) },
}));
vi.mock("../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("./ExternalConversationSettings", () => ({ ExternalConversationSettings: () => null }));
const bridgeDialog = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock("./sequences/bridge-connect-dialog", () => ({
  BridgeConnectDialog: (props: Record<string, unknown>) => {
    bridgeDialog.props = props;
    return props.open ? <div data-testid="bridge-dialog">{String(props.title)}</div> : null;
  },
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce(
      (text, part, index) => `${text}${index > 0 ? String(values[index - 1]) : ""}${part}`,
      "",
    );
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children?: ReactNode }) => children,
  };
});
vi.mock("@althius/ui-web", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: ({
      children,
      onClick,
      disabled,
      render,
      ...props
    }: ComponentProps<"button"> & {
      variant?: string;
      size?: string;
      render?: React.ReactElement<{ children?: ReactNode; href?: string; target?: string }>;
    }) => {
      if (render) {
        return (
          <a
            href={render.props.href}
            target={render.props.target}
            onClick={onClick as never}
            {...(props as ComponentProps<"a">)}
          >
            {render.props.children ?? children}
          </a>
        );
      }
      return (
        <button type="button" disabled={disabled} onClick={onClick} {...props}>
          {children}
        </button>
      );
    },
    Spinner: (props: ComponentProps<"svg">) => <svg role="status" {...props} />,
    Dialog: Pass,
    DialogClose: Pass,
    DialogContent: Pass,
    DialogTitle: Pass,
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuTrigger: ({ children, disabled }: ComponentProps<"button">) => (
      <button type="button" disabled={disabled}>
        {children}
      </button>
    ),
    DropdownMenuItem: ({ children, onClick }: ComponentProps<"button">) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
    NativeSelect: (props: ComponentProps<"select">) => <select {...props} />,
    NativeSelectOption: (props: ComponentProps<"option">) => <option {...props} />,
    Input: (props: ComponentProps<"input">) => <input {...props} />,
  };
});

import { MessagingSettingsPanel } from "./MessagingSettingsPanel";

const identity = {
  id: "mi-1",
  provider: "telegram",
  address: "424242",
  botId: "bot-1",
  botName: "Chief",
};

function statusWith(identities: (typeof identity)[]) {
  return { enabled: true, providers: ["telegram"], openSignup: false, identities };
}

function pendingStatus() {
  let resolve!: (status: ReturnType<typeof statusWith>) => void;
  const promise = new Promise<ReturnType<typeof statusWith>>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let client: QueryClient;

async function renderOverlay() {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MessagingSettingsPanel />
      </QueryClientProvider>,
    ),
  );
  // Let query results reach the screen.
  await act(async () => vi.advanceTimersByTimeAsync(0));
}

beforeEach(() => {
  vi.useFakeTimers();
  messaging.installations.list.mockResolvedValue({ available: false, installations: [] });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
  messaging.status.mockReset();
  messaging.channels.list.mockReset();
  messaging.channels.list.mockResolvedValue([]);
  messaging.telegramSetup.get.mockResolvedValue({ canConfigure: false, configured: false });
  messaging.whatsappLine.get.mockResolvedValue({ canConfigure: false, connected: false });
});

/** The Connect button on the row of a chat app. */
function connectButton(app: string) {
  return [...container.querySelectorAll("button")].find(
    (button) =>
      button.textContent === "Connect" &&
      button.closest('[data-testid="messaging-apps"] > div > *')?.textContent?.startsWith(app),
  );
}

function telegramItem() {
  return connectButton("Telegram");
}

async function startLink() {
  await renderOverlay();
  await act(async () => telegramItem()?.click());
  expect(container.querySelector('[data-testid="messaging-link-code"]')).not.toBeNull();
}

it("lists a chat app linked from the chat app without reopening the dialog", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  expect(container.textContent).not.toContain("424242");

  // The code is sent from the chat app; the server now reports the identity.
  messaging.status.mockResolvedValue(statusWith([identity]));
  await act(async () => vi.advanceTimersByTimeAsync(3_000));

  expect(container.textContent).toContain("424242");
  expect(container.querySelector('[data-testid="messaging-link-code"]')).toBeNull();
});

it("says it is waiting for the code while it is shown, and says the link worked once it did", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  const waiting = container.querySelector('[data-testid="messaging-link-waiting"]');
  expect(waiting?.textContent).toBe("Waiting for you to send the code…");
  expect(container.querySelector('[data-testid="messaging-link-done"]')).toBeNull();

  messaging.status.mockResolvedValue(statusWith([identity]));
  await act(async () => vi.advanceTimersByTimeAsync(3_000));

  expect(container.querySelector('[data-testid="messaging-link-waiting"]')).toBeNull();
  expect(container.querySelector('[data-testid="messaging-link-done"]')?.textContent).toBe(
    "Linked. You can now talk to Chief on Telegram.",
  );
});

it("does not offer to connect a bot that already talks on another chat app, and says so", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([identity]),
    providers: ["telegram", "whatsapp"],
    addresses: { whatsapp: "+15550001111" },
  });
  await renderOverlay();
  const row = [...container.querySelectorAll('[data-testid="messaging-apps"] > div > *')].find(
    (item) => item.textContent?.startsWith("WhatsApp"),
  );
  expect(row?.textContent).toContain("Chief already talks on Telegram. Pick another bot.");
  const connect = [...(row?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent === "Connect",
  );
  expect(connect?.hasAttribute("disabled")).toBe(true);
});

it("shows the apps of the selected bot only: its own link, and the other app unavailable", async () => {
  api.bots.list.mockResolvedValue([
    { id: "bot-1", name: "Chief" },
    { id: "bot-2", name: "Other" },
  ] as never);
  try {
    messaging.status.mockResolvedValue({
      ...statusWith([
        identity,
        { id: "mi-2", provider: "whatsapp", address: "lid-9", botId: "bot-2", botName: "Other" },
      ]),
      providers: ["telegram", "whatsapp"],
      addresses: { whatsapp: "+15550001111" },
    });
    await renderOverlay();
    const rows = () =>
      [...container.querySelectorAll('[data-testid="messaging-apps"] > div > *')].map(
        (row) => row.textContent ?? "",
      );

    // Chief is the first bot: its Telegram link shows, and WhatsApp is unavailable because it already talks on Telegram.
    expect(rows().some((row) => row.startsWith("Telegram") && row.includes("424242, Chief"))).toBe(
      true,
    );
    expect(
      rows().some(
        (row) => row.startsWith("WhatsApp") && row.includes("Chief already talks on Telegram"),
      ),
    ).toBe(true);
    expect(container.textContent).not.toContain("lid-9");

    const select = container.querySelector("select");
    await act(async () => {
      if (!select) return;
      select.value = "bot-2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(rows().some((row) => row.startsWith("WhatsApp") && row.includes("lid-9, Other"))).toBe(
      true,
    );
    expect(
      rows().some(
        (row) => row.startsWith("Telegram") && row.includes("Other already talks on WhatsApp"),
      ),
    ).toBe(true);
    expect(container.textContent).not.toContain("424242");
  } finally {
    api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Chief" }]);
  }
});

it("stops polling once the link code expires", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  await act(async () => vi.advanceTimersByTimeAsync(20_000));
  expect(container.querySelector('[data-testid="messaging-link-code"]')).toBeNull();
  const calls = messaging.status.mock.calls.length;

  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(messaging.status.mock.calls.length).toBe(calls);
});

it.each([
  [403, 1],
  [404, 1],
  [503, 4],
])("after a %i status poll, link polls total %i", async (status, polls) => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  const calls = messaging.status.mock.calls.length;
  messaging.status.mockRejectedValueOnce(Object.assign(new Error("Refused"), { status }));
  await act(async () => vi.advanceTimersByTimeAsync(12_000));
  expect(messaging.status).toHaveBeenCalledTimes(calls + polls);
});

it("detects a same-address relink to the selected bot", async () => {
  messaging.status.mockResolvedValue(
    statusWith([{ ...identity, botId: "bot-2", botName: "Other" }]),
  );
  await startLink();
  expect(container.textContent).toContain("424242, Other");

  messaging.status.mockResolvedValue(statusWith([identity]));
  await act(async () => vi.advanceTimersByTimeAsync(3_000));

  expect(container.textContent).toContain("424242, Chief");
  expect(container.textContent).not.toContain("424242, Other");
  expect(container.querySelector('[data-testid="messaging-link-code"]')).toBeNull();
});

it("ignores links to a different bot", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  messaging.status.mockResolvedValue(statusWith([{ ...identity, botId: "bot-2" }]));
  await act(async () => vi.advanceTimersByTimeAsync(3_000));
  expect(container.querySelector('[data-testid="messaging-link-code"]')).not.toBeNull();
});

it("keeps the detected identity when refreshing other lists fails", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  messaging.status.mockResolvedValue(statusWith([identity]));
  messaging.channels.list.mockRejectedValueOnce(new Error("Unavailable"));
  await act(async () => vi.advanceTimersByTimeAsync(3_000));

  expect(container.textContent).toContain("424242");
  expect(container.querySelector('[data-testid="messaging-link-code"]')).toBeNull();
  const calls = messaging.status.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(3_000));
  expect(messaging.status).toHaveBeenCalledTimes(calls);
});

it("waits for a pending poll to settle before scheduling another", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  const pending = pendingStatus();
  messaging.status.mockReturnValueOnce(pending.promise);
  const calls = messaging.status.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(9_000));
  expect(messaging.status).toHaveBeenCalledTimes(calls + 1);

  await act(async () => pending.resolve(statusWith([])));
  await act(async () => vi.advanceTimersByTimeAsync(2_999));
  expect(messaging.status).toHaveBeenCalledTimes(calls + 1);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(messaging.status).toHaveBeenCalledTimes(calls + 2);
});

it("ignores a previous code's pending response after issuing a new code", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  const pending = pendingStatus();
  messaging.status.mockReturnValueOnce(pending.promise);
  await act(async () => vi.advanceTimersByTimeAsync(3_000));
  await act(async () => telegramItem()?.click());
  const calls = messaging.status.mock.calls.length;
  await act(async () => pending.resolve(statusWith([identity])));

  expect(container.querySelector('[data-testid="messaging-link-code"]')).not.toBeNull();
  expect(container.textContent).not.toContain("424242");
  expect(messaging.status).toHaveBeenCalledTimes(calls);
});

it("ignores a pending response after expiry", async () => {
  messaging.status.mockResolvedValue(statusWith([]));
  await startLink();
  const pending = pendingStatus();
  messaging.status.mockReturnValueOnce(pending.promise);
  await act(async () => vi.advanceTimersByTimeAsync(20_000));
  const calls = messaging.status.mock.calls.length;
  await act(async () => pending.resolve(statusWith([identity])));
  await act(async () => vi.advanceTimersByTimeAsync(3_000));

  expect(container.querySelector('[data-testid="messaging-link-code"]')).toBeNull();
  expect(container.textContent).not.toContain("424242");
  expect(messaging.status).toHaveBeenCalledTimes(calls);
});

it("connects Slack to the default bot through workspace authorization", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["slack"] });
  messaging.installations.list.mockResolvedValue({ available: true, installations: [] });
  const popup = { opener: window, location: { href: "about:blank" }, close: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(popup as never);
  messaging.installations.start.mockResolvedValue({ url: "https://slack.example.test/authorize" });
  try {
    await renderOverlay();
    const buttons = [...container.querySelectorAll("button")];
    expect(container.textContent).toContain("Chat with your bot from Slack.");
    expect(buttons.filter((button) => button.textContent === "Connect")).toHaveLength(1);
    expect(buttons.some((button) => ["Slack", "Link DMs"].includes(button.textContent ?? ""))).toBe(
      false,
    );
    expect(container.querySelector("select")).toBeNull();
    await act(async () => buttons.find((button) => button.textContent === "Connect")!.click());
    expect(messaging.installations.start).toHaveBeenCalledWith({});
    expect(messaging.link.start).not.toHaveBeenCalled();
    expect(popup.opener).toBeNull();
    expect(popup.location.href).toBe("https://slack.example.test/authorize");
  } finally {
    open.mockRestore();
  }
});

it("shows Slack as its own row, apart from apps linked with a code", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["slack", "telegram"] });
  messaging.installations.list.mockResolvedValue({ available: true, installations: [] });
  await renderOverlay();
  const items = [...container.querySelectorAll("button")].map((button) => button.textContent);
  expect(items).toContain("Connect");
  expect(telegramItem()).toBeDefined();
  expect(items).not.toContain("Slack");
});

it("keeps code linking for legacy Slack deployments", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["slack"] });
  await renderOverlay();
  await act(async () => connectButton("Slack")!.click());
  expect(messaging.link.start).toHaveBeenCalledWith({ botId: "bot-1" });
  expect(messaging.installations.start).not.toHaveBeenCalled();
});

it("links DMs to the bot that answers in the workspace", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([identity]),
    providers: ["slack", "telegram"],
  });
  messaging.installations.list.mockResolvedValue({
    available: true,
    installations: [
      { id: "install-1", provider: "slack", workspaceName: "Example workspace", botId: "bot-2" },
    ],
  } as never);
  api.bots.list.mockResolvedValueOnce([
    { id: "bot-1", name: "Chief" },
    { id: "bot-2", name: "Team" },
  ]);
  await renderOverlay();
  await act(async () =>
    [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Link DMs")!
      .click(),
  );
  expect(messaging.link.start).toHaveBeenCalledWith({ botId: "bot-2" });
  expect(container.querySelector('[data-testid="messaging-link-code"]')).not.toBeNull();
});

async function reopen() {
  act(() => root.unmount());
  await client.invalidateQueries();
  root = createRoot(container);
}

it("reopens with cached chat apps and refreshes them in the background", async () => {
  messaging.status.mockResolvedValue(statusWith([identity]));
  await renderOverlay();
  expect(container.textContent).toContain("424242");
  await reopen();

  const pending = pendingStatus();
  messaging.status.mockReturnValueOnce(pending.promise);
  await renderOverlay();
  // Painted from the cache while the refresh is still out.
  expect(container.textContent).toContain("424242");
  await act(async () => pending.resolve(statusWith([])));
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(container.textContent).not.toContain("424242");
});

it("says when reopening could not refresh, while still showing cached chat apps", async () => {
  messaging.status.mockResolvedValue(statusWith([identity]));
  await renderOverlay();
  await reopen();

  messaging.status.mockRejectedValue(new Error("offline"));
  await renderOverlay();
  expect(container.textContent).toContain("Couldn't load messaging settings");
  expect(container.textContent).toContain("424242");
});

it("keeps an unlink when an older status read lands after it", async () => {
  messaging.status.mockResolvedValue(statusWith([identity]));
  await renderOverlay();
  await reopen();

  const older = pendingStatus();
  messaging.status.mockReturnValueOnce(older.promise).mockResolvedValue(statusWith([]));
  messaging.identities.unlink.mockResolvedValue({ ok: true });
  await renderOverlay();
  const unlink = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Disconnect"),
  );
  await act(async () => unlink?.click());
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(container.textContent).not.toContain("424242");
  // The read sent before the unlink still reports the identity; it must not come back.
  await act(async () => older.resolve(statusWith([identity])));
  await act(async () => vi.advanceTimersByTimeAsync(20));
  expect(container.textContent).not.toContain("424242");
});

it("keeps a removed Slack workspace gone when an older read lands after it", async () => {
  const workspace = {
    available: true,
    installations: [
      {
        id: "inst-1",
        provider: "slack",
        workspaceName: "Acme HQ",
        botId: "bot-1",
        botName: "Chief",
      },
    ],
  };
  messaging.status.mockResolvedValue(statusWith([]));
  messaging.installations.list.mockResolvedValue(workspace as never);
  await renderOverlay();
  // The bot's name comes with the workspace: it may live in another space.
  expect(container.textContent).toContain("Acme HQ, Chief");
  await reopen();

  let answerOlder!: (value: typeof workspace) => void;
  messaging.installations.list
    .mockReturnValueOnce(new Promise((done) => (answerOlder = done)) as never)
    .mockResolvedValue({ available: true, installations: [] });
  messaging.installations.remove.mockResolvedValue({ ok: true });
  await renderOverlay();
  const remove = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Disconnect",
  );
  if (!remove) throw new Error("Missing remove button");
  await act(async () => remove.click());
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(container.textContent).not.toContain("Acme HQ");
  await act(async () => answerOlder(workspace));
  await act(async () => vi.advanceTimersByTimeAsync(20));
  expect(container.textContent).not.toContain("Acme HQ");
});

it("says which line to send the code to when the app has one", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([]),
    providers: ["sendblue"],
    addresses: { sendblue: "+15550001111" },
  });
  await renderOverlay();
  await act(async () => connectButton("iMessage")?.click());
  expect(container.querySelector('[data-testid="messaging-link-code"]')?.textContent).toContain(
    "+15550001111",
  );
});

it("keeps DM linking available for each connected workspace", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([{ ...identity, provider: "slack" }]),
    providers: ["slack"],
  });
  messaging.installations.list.mockResolvedValue({
    available: true,
    installations: [
      { id: "install-1", provider: "slack", workspaceName: "First workspace", botId: "bot-1" },
      { id: "install-2", provider: "slack", workspaceName: "Second workspace", botId: "bot-1" },
    ],
  } as never);
  await renderOverlay();
  expect(
    [...container.querySelectorAll("button")].filter((button) => button.textContent === "Link DMs"),
  ).toHaveLength(2);
});

it("lets members link personal DMs without owning the workspace connection", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["slack"] });
  messaging.installations.list.mockResolvedValue({
    available: true,
    installations: [],
    personalLinkAvailable: true,
  } as never);
  await renderOverlay();
  await act(async () =>
    [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Link DMs")!
      .click(),
  );
  expect(messaging.link.start).toHaveBeenCalledWith({ botId: "bot-1" });
  expect(messaging.installations.start).not.toHaveBeenCalled();
});

it("keeps other apps usable and withholds Slack when its setup method cannot load", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["slack", "telegram"] });
  messaging.installations.list.mockRejectedValue(new Error("unavailable"));
  await renderOverlay();
  const buttons = [...container.querySelectorAll("button")];
  expect(telegramItem()!.disabled).toBe(false);
  expect(buttons.some((button) => button.textContent === "Slack")).toBe(false);
  await act(async () => telegramItem()!.click());
  expect(messaging.link.start).toHaveBeenCalledWith({ botId: "bot-1" });
});

it("lets a member choose which bot their DMs link to in a teammate's workspace", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["slack"] });
  messaging.installations.list.mockResolvedValue({
    available: true,
    installations: [],
    personalLinkAvailable: true,
  } as never);
  api.bots.list.mockResolvedValueOnce([
    { id: "bot-1", name: "Chief" },
    { id: "bot-2", name: "Team" },
  ]);
  await renderOverlay();
  const select = container.querySelector("select")!;
  await act(async () => {
    select.value = "bot-2";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () =>
    [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Link DMs")!
      .click(),
  );
  expect(messaging.link.start).toHaveBeenCalledWith({ botId: "bot-2" });
});

it("keeps a teammate's DM link next to the user's own workspace elsewhere", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["slack"] });
  messaging.installations.list.mockResolvedValue({
    available: true,
    installations: [
      {
        id: "install-1",
        provider: "slack",
        workspaceName: "Home",
        botId: "bot-2",
        botName: "Team",
      },
    ],
    personalLinkAvailable: true,
  } as never);
  await renderOverlay();
  const links = [...container.querySelectorAll("button")].filter(
    (button) => button.textContent === "Link DMs",
  );
  expect(links).toHaveLength(2);
  await act(async () => links[1]!.click());
  expect(messaging.link.start).toHaveBeenCalledWith({ botId: "bot-1" });
});

it("renders the space name next to the bot name when linked", async () => {
  api.spaces.list.mockResolvedValueOnce({
    current: { id: "ws-1", name: "Engineering Ops", externalConversations: [] },
  } as never);
  api.bots.list.mockResolvedValueOnce([{ id: "bot-1", name: "Chief", spaceId: "ws-1" }] as never);
  messaging.status.mockResolvedValue(statusWith([identity]));
  await renderOverlay();
  expect(container.textContent).toContain("424242, Chief, Engineering Ops");
});

it("shows an 'Open in Telegram' button pointing to the t.me deep link", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([]),
    addresses: { telegram: "AlthiusBot" },
  });
  await startLink();
  const openButton = [...container.querySelectorAll("a, button")].find(
    (el) => el.textContent === "Open in Telegram",
  );
  expect(openButton).toBeTruthy();
  expect(openButton?.getAttribute("href")).toBe("https://t.me/AlthiusBot?start=ABCD-2345");
});

it("does not show 'Open in Telegram' for WhatsApp", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([]),
    providers: ["whatsapp"],
    addresses: { whatsapp: "+15550001111" },
  });
  await renderOverlay();
  const waButton = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "WhatsApp",
  );
  if (waButton) {
    await act(async () => waButton.click());
    expect(container.textContent).not.toContain("Open in Telegram");
  }
});

it("renders error state with retry button on failure", async () => {
  messaging.status.mockRejectedValue(new Error("Network failed"));
  await renderOverlay();
  const errorState = container.querySelector('[data-testid="messaging-error"]');
  expect(errorState).not.toBeNull();
  expect(container.textContent).toContain("Couldn't load messaging settings");
  const retryButton = [...container.querySelectorAll("button")].find(
    (btn) => btn.textContent === "Try again",
  );
  expect(retryButton).toBeTruthy();
  messaging.status.mockResolvedValue(statusWith([]));
  await act(async () => retryButton!.click());
  expect(messaging.status).toHaveBeenCalled();
});

it("always shows Telegram and WhatsApp, and says which one this server does not offer", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), enabled: false, providers: [] });
  await renderOverlay();
  const apps = container.querySelector('[data-testid="messaging-apps"]')?.textContent ?? "";
  expect(apps).toContain("Telegram");
  expect(apps).toContain("WhatsApp");
  expect(apps).toContain("Not set up on this server");
  expect(telegramItem()).toBeUndefined();
});

it("lets an admin set up the deployment's Telegram bot from the row, and then offers to connect", async () => {
  messaging.telegramSetup.get.mockResolvedValue({ canConfigure: true, configured: false });
  messaging.status.mockResolvedValue({ ...statusWith([]), enabled: true, providers: [] });
  await renderOverlay();
  const setUp = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Set up",
  );
  expect(setUp).toBeDefined();
  await act(async () => setUp?.click());
  const input = container.querySelector<HTMLInputElement>('[data-testid="telegram-setup"] input');
  expect(input?.type).toBe("password");
  messaging.status.mockResolvedValue({ ...statusWith([]), providers: ["telegram"] });
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "123:abc");
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    container.querySelector<HTMLFormElement>('[data-testid="telegram-setup"]')?.requestSubmit(),
  );
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(messaging.telegramSetup.save).toHaveBeenCalledWith({ token: "123:abc" });
  expect(container.querySelector('[data-testid="telegram-setup"]')).toBeNull();
  expect(telegramItem()).toBeDefined();
});

it("lets an admin connect the WhatsApp line with the bridge's QR code, as the line for talking to bots", async () => {
  messaging.whatsappLine.get.mockResolvedValue({ canConfigure: true, connected: false });
  messaging.status.mockResolvedValue({ ...statusWith([]), enabled: true, providers: [] });
  await renderOverlay();
  const setUp = [...container.querySelectorAll("button")].find(
    (button) =>
      button.textContent === "Set up" &&
      button
        .closest('[data-testid="messaging-apps"] > div > *')
        ?.textContent?.startsWith("WhatsApp"),
  );
  expect(setUp).toBeDefined();
  await act(async () => setUp?.click());
  expect(container.querySelector('[data-testid="bridge-dialog"]')?.textContent).toBe(
    "WhatsApp for talking to bots",
  );
  expect(bridgeDialog.props?.channel).toBe("whatsapp");
});

it("opens WhatsApp on the line's chat with the code typed, once the line is connected", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([]),
    providers: ["whatsapp"],
    addresses: { whatsapp: "5511999990000" },
  });
  await renderOverlay();
  await act(async () => connectButton("WhatsApp")?.click());
  const link = container.querySelector<HTMLAnchorElement>('[data-testid="messaging-link-code"] a');
  expect(link?.getAttribute("href")).toBe("https://wa.me/5511999990000?text=ABCD-2345");
});

it("does not offer to set up Telegram to someone who is not an admin", async () => {
  messaging.status.mockResolvedValue({ ...statusWith([]), enabled: true, providers: [] });
  await renderOverlay();
  const labels = [...container.querySelectorAll("button")].map((button) => button.textContent);
  expect(labels).not.toContain("Set up");
});

it("shows what a linked app is connected to, with a way to disconnect", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([identity]),
    providers: ["telegram", "whatsapp"],
  });
  await renderOverlay();
  const apps = container.querySelector('[data-testid="messaging-apps"]')?.textContent ?? "";
  expect(apps).toContain("Chief");
  expect(apps).toContain("Disconnect");
  // The other app, not linked yet, offers to connect.
  expect(connectButton("WhatsApp")).toBeDefined();
});

it("opens Telegram on its own and shows a QR code for the same link", async () => {
  messaging.status.mockResolvedValue({
    ...statusWith([]),
    addresses: { telegram: "@althius_test_bot" },
  });
  const popup = { opener: window, location: { href: "about:blank" }, close: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(popup as never);
  try {
    await renderOverlay();
    await act(async () => telegramItem()?.click());
    expect(popup.location.href).toBe("https://t.me/althius_test_bot?start=ABCD-2345");
    expect(popup.opener).toBeNull();
    expect(container.querySelector('[data-testid="messaging-link-code"] svg')).not.toBeNull();
  } finally {
    open.mockRestore();
  }
});
