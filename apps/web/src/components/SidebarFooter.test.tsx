// @vitest-environment jsdom
import type { DesktopUpdateState } from "@althius/contracts";
import { Toaster } from "@althius/ui-web";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DesktopUpdatesProvider } from "./DesktopUpdates";
import { SidebarFooter, sidebarMarkCount } from "./SidebarFooter";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.althiusDesktop;
  vi.restoreAllMocks();
});
async function render(
  name = "Demo User",
  image?: string,
  onIntegrations = vi.fn(),
  onBoard?: () => void,
  logos?: Array<{ name: string; logo?: string }>,
  mini = false,
  onSettings = vi.fn(),
  onHelp = vi.fn(),
) {
  const email = "account@althius.test";
  await act(async () =>
    root.render(
      <DesktopUpdatesProvider>
        <SidebarFooter
          logos={logos}
          mini={mini}
          name={name}
          initials={name
            .split(" ")
            .map((part) => part[0])
            .join("")
            .slice(0, 2)
            .toUpperCase()}
          image={image}
          email={email}
          open
          onOpenChange={() => {}}
          onIntegrations={onIntegrations}
          onSkills={vi.fn()}
          onBoard={onBoard}
          onArtifacts={() => {}}
          onSettings={onSettings}
          onUsage={() => {}}
          onHelp={onHelp}
          onLogOut={() => {}}
          signingOut={false}
          logOutError={null}
        />
        <Toaster />
      </DesktopUpdatesProvider>,
    ),
  );
}
function bridge(phase: DesktopUpdateState["phase"]) {
  const state: DesktopUpdateState = {
    phase,
    currentVersion: "0.1.0",
    availableVersion: "0.2.0",
    percent: null,
    message: null,
    checkedAt: null,
  };
  const install = vi.fn(async () => state);
  window.althiusDesktop = {
    platform: "darwin",
    window: {
      close: async () => {},
      minimize: async () => {},
      toggleMaximize: async () => {},
      state: async () => ({ minimized: false, maximized: false, fullScreen: false }),
    },
    oauth: { onCallback: () => () => {} },
    update: {
      state: async () => state,
      install,
      download: async () => state,
      check: async () => state,
    },
  };
  return install;
}
it("hides update controls without a desktop bridge", async () => {
  await render();
  expect(document.querySelector('[aria-label="Install update"]')).toBeNull();
  expect(document.body.textContent).not.toContain("New update available");
});
it.each(["unsupported", "idle", "available", "downloading", "checking", "error"] as const)(
  "hides install controls in phase %s",
  async (phase) => {
    bridge(phase);
    await render();
    expect(document.querySelector('[aria-label="Install update"]')).toBeNull();
    expect(document.body.textContent).not.toContain("New update available");
  },
);
it("installs the ready update only through the footer button", async () => {
  const install = bridge("ready");
  await render("Ada Lovelace");
  const icon = document.querySelector<HTMLButtonElement>('[aria-label="Install update"]')!;
  expect(icon).not.toBeNull();
  expect(document.body.textContent).not.toContain("New update available");
  await act(async () => icon.click());
  expect(install).toHaveBeenCalledTimes(1);
  expect(
    [...document.querySelectorAll("button")].some((button) => button.textContent === "Install"),
  ).toBe(false);
});
it("shows the account image and falls back to the initial after a load error", async () => {
  await render("Ada Lovelace", "https://example.test/avatar.png");
  const trigger = host.querySelector('[data-testid="user-menu-trigger"]')!;
  const image = trigger.querySelector("img")!;
  expect(image.src).toBe("https://example.test/avatar.png");
  await act(async () => image.dispatchEvent(new Event("error")));
  expect(trigger.querySelector("img")).toBeNull();
  expect(trigger.textContent).toBe("AL");
});

it("opens integrations and keeps the existing account actions and links", async () => {
  const onIntegrations = vi.fn();
  await render("Demo User", undefined, onIntegrations, vi.fn());
  const connect = [...host.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Connect apps"),
  )!;
  await act(async () => connect.click());
  expect(onIntegrations).toHaveBeenCalledOnce();
  const menu = document.querySelector('[data-slot="popover-content"]')!;
  expect(menu.querySelector('[data-testid="account-menu-header"]')).not.toBeNull();
  expect(
    [...menu.querySelectorAll("[data-account-menu-row]")].map((row) => row.textContent),
  ).toEqual(["Settings", "Skills", "Artifacts", "Board", "Usage", "Help", "Log out"]);
  expect(host.querySelector('[data-testid="user-menu-trigger"]')?.getAttribute("aria-label")).toBe(
    "Account menu for Demo User",
  );
});
it("omits Board when unavailable", async () => {
  await render();
  expect(document.querySelector('[data-slot="popover-content"]')?.textContent).not.toContain(
    "Board",
  );
});

it("no longer offers a mobile app", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Android");
  await render();
  const menu = document.querySelector('[data-slot="popover-content"]')!;
  expect(menu.textContent).not.toContain("mobile app");
  expect(menu.querySelector("a[href*='.apk'], a[href*='apps.apple.com']")).toBeNull();
});

it("offers Settings in the user menu", async () => {
  const onSettings = vi.fn();
  await render("Demo User", undefined, vi.fn(), undefined, undefined, false, onSettings);
  const menu = document.querySelector('[data-slot="popover-content"]')!;
  const row = [...menu.querySelectorAll("button")].find((b) => b.textContent === "Settings");
  expect(row).toBeTruthy();
  await act(async () => row?.click());
  expect(onSettings).toHaveBeenCalledOnce();
});

it("offers Connect apps in the user menu only when collapsed", async () => {
  await render("Demo User", undefined, vi.fn(), undefined, undefined, false);
  expect(document.querySelector('[data-slot="popover-content"]')?.textContent).not.toContain(
    "Connect apps",
  );
  await act(async () => root.unmount());
  root = createRoot(host);
  await render("Demo User", undefined, vi.fn(), undefined, undefined, true);
  expect(document.querySelector('[data-slot="popover-content"]')?.textContent).toContain(
    "Connect apps",
  );
});

it("offers light, dark and system", async () => {
  await render();
  const menu = document.querySelector('[data-slot="popover-content"]')!;
  const options = ["system", "light", "dark"].map((value) =>
    menu.querySelector(`[data-testid="ui-appearance-${value}"]`),
  );
  expect(options.every(Boolean)).toBe(true);
});

it("saves the chosen theme under the stored appearance key and applies it", async () => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  await render();
  const pick = async (value: string) =>
    act(async () =>
      document.querySelector<HTMLElement>(`[data-testid="ui-appearance-${value}"]`)?.click(),
    );
  await pick("light");
  expect(localStorage.getItem("althius.uiAppearance")).toBe("light");
  expect(document.documentElement.dataset.theme).toBe("light");
  await pick("dark");
  expect(localStorage.getItem("althius.uiAppearance")).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
});

it("renders Claude, ChatGPT, and Grok scribble marks in the apps pill with hover fan", async () => {
  await render("Demo User", undefined, undefined, undefined, [
    { name: "Slack", logo: "https://example.test/slack.svg" },
  ]);
  const pill = [...host.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Connect apps"),
  )!;
  const faces = [...pill.querySelectorAll<HTMLElement>("[data-app-face]")];
  expect(faces.map((face) => face.getAttribute("data-app-face"))).toEqual([
    "claude",
    "chatgpt",
    "grok",
  ]);
  expect(pill.querySelector('[data-connector="missing"]')).toBeNull();
});
it.each(["throw", "state"] as const)(
  "reveals a %s install failure after Later",
  async (failure) => {
    const install = bridge("ready");
    if (failure === "throw") install.mockRejectedValueOnce(new Error("offline"));
    else
      install.mockResolvedValueOnce({
        ...(await window.althiusDesktop!.update.state()),
        phase: "error",
        message: "Update could not be installed",
      });
    await render();
    // The notice is a toast, which mounts and leaves on the toaster's own timers.
    const notice = () => document.querySelector('[aria-label="Desktop update"]');
    const later = () =>
      [...notice()!.querySelectorAll("button")].find((button) => button.textContent === "Later")!;
    await vi.waitFor(() => expect(notice()).not.toBeNull());
    await act(async () => later().click());
    await vi.waitFor(() => expect(notice()).toBeNull());
    await act(async () =>
      document.querySelector<HTMLButtonElement>('[aria-label="Install update"]')!.click(),
    );
    await vi.waitFor(() =>
      expect(notice()?.querySelector('[role="status"]')?.textContent).toBe(
        failure === "throw"
          ? "Could not complete the update. Try again."
          : "Update could not be installed",
      ),
    );
    await act(async () => later().click());
    await vi.waitFor(() => expect(notice()).toBeNull());
  },
);

it.each([
  [-20, 0],
  [0, 0],
  [25, 0],
  [26, 1],
  [47, 1],
  [48, 2],
  [69, 2],
  [70, 3],
  [200, 3],
])("fits marks into %ipx without consuming label or padding space", (width, count) => {
  expect(sidebarMarkCount(width)).toBe(count);
});

it("keeps at most three scribble marks with matching size classes", async () => {
  await render("Demo User", undefined, undefined, undefined, [
    { name: "Gmail", logo: "https://example.test/gmail.svg" },
    { name: "Notion" },
    { name: "GitHub", logo: "https://example.test/github.svg" },
    { name: "Slack" },
  ]);
  const pill = [...host.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Connect apps"),
  )!;
  const marks = [...pill.querySelectorAll<SVGElement>("svg[data-connector]")];
  expect(marks).toHaveLength(3);
  expect(marks.map((mark) => mark.getAttribute("data-connector"))).toEqual([
    "claude",
    "chatgpt",
    "grok",
  ]);
});

it("opens the help center from Help", async () => {
  const onHelp = vi.fn();
  await render("Demo User", undefined, vi.fn(), undefined, undefined, false, vi.fn(), onHelp);
  const help = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Help",
  )!;
  await act(async () => help.click());
  expect(onHelp).toHaveBeenCalledTimes(1);
});
it("draws one line between Help and Log out when there is no invitation to show, not two", async () => {
  await render();
  const lines = [...document.querySelectorAll<HTMLElement>("div.my-1.border-t")];
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    expect(line.previousElementSibling?.classList.contains("border-t")).toBeFalsy();
    expect(line.nextElementSibling?.classList.contains("border-t")).toBeFalsy();
  }
});

it("shows Operator in the account menu only when onOperator is provided", async () => {
  await render();
  expect(document.querySelector('[data-testid="operator-nav"]')).toBeNull();
  const onOperator = vi.fn();
  await act(async () =>
    root.render(
      <DesktopUpdatesProvider>
        <SidebarFooter
          name="Demo User"
          initials="DU"
          email="account@althius.test"
          open
          onOpenChange={() => {}}
          onIntegrations={() => {}}
          onSkills={() => {}}
          onOperator={onOperator}
          onArtifacts={() => {}}
          onSettings={() => {}}
          onUsage={() => {}}
          onHelp={() => {}}
          onLogOut={() => {}}
          signingOut={false}
          logOutError={null}
        />
        <Toaster />
      </DesktopUpdatesProvider>,
    ),
  );
  const row = document.querySelector('[data-testid="operator-nav"]');
  expect(row).not.toBeNull();
  expect(row?.textContent).toContain("Operator");
  await act(async () => {
    row?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onOperator).toHaveBeenCalledOnce();
});
