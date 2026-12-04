// @vitest-environment jsdom

import type { AccountSecurity } from "@althius/contracts";
import type * as UiWeb from "@althius/ui-web";
import type { ReactNode } from "react";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
    i18n: { locale: "en" },
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

const toggleGroupChange = vi.hoisted(
  () => ({ current: undefined }) as { current?: (value: string[]) => void },
);

vi.mock("@althius/ui-web", async (importOriginal) => ({
  BotAvatar: () => null,
  Button: ({ children, ...props }: React.ComponentProps<"button">) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  buttonVariants: (await importOriginal<typeof UiWeb>()).buttonVariants,
  Meter: (await importOriginal<typeof UiWeb>()).Meter,
  MeterIndicator: (await importOriginal<typeof UiWeb>()).MeterIndicator,
  MeterTrack: (await importOriginal<typeof UiWeb>()).MeterTrack,
  Field: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  FieldLabel: ({ children, htmlFor }: { children?: ReactNode; htmlFor?: string }) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
  Input: (props: React.ComponentProps<"input">) => <input {...props} />,
  Label: ({ children, htmlFor }: { children?: ReactNode; htmlFor?: string }) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
  Switch: ({
    checked,
    onCheckedChange,
    ...props
  }: {
    checked: boolean;
    onCheckedChange?: (checked: boolean) => void;
  } & React.ComponentProps<"button">) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange?.(!checked)}
      {...props}
    />
  ),
  Toggle: ({
    children,
    onPressedChange,
    pressed: _pressed,
    variant: _variant,
    ...props
  }: {
    children?: ReactNode;
    onPressedChange?: () => void;
    pressed?: boolean;
    variant?: string;
  } & React.ComponentProps<"button">) => (
    <button type="button" onClick={() => onPressedChange?.()} {...props}>
      {children}
    </button>
  ),
  ToggleGroup: ({
    children,
    onValueChange,
  }: {
    children?: ReactNode;
    onValueChange?: (value: string[]) => void;
  }) => {
    toggleGroupChange.current = onValueChange;
    return <div>{children}</div>;
  },
  ToggleGroupItem: ({ children, value }: { children?: ReactNode; value?: string }) => (
    <button type="button" onClick={() => value && toggleGroupChange.current?.([value])}>
      {children}
    </button>
  ),
  OptionSelect: ({ "data-testid": testId }: { "data-testid"?: string }) => (
    <div data-testid={testId} />
  ),
  cn: (...values: unknown[]) => values.filter(Boolean).join(" "),
}));

const accountPolicy = vi.hoisted(() => ({
  passwordChangeEnabled: undefined as boolean | undefined,
  hasPassword: true,
}));
vi.mock("../components/AccountAccess", () => ({
  AccountAccess: ({ onSecurity }: { onSecurity: (value: AccountSecurity) => void }) => {
    useEffect(
      () =>
        onSecurity({
          hasPassword: accountPolicy.hasPassword,
          passwordChangeEnabled: accountPolicy.passwordChangeEnabled,
          freshOidcAuth: false,
          ssoLinked: false,
          emailDeletion: false,
          sso: null,
        }),
      [onSecurity],
    );
    return null;
  },
}));

vi.mock("../components/AccountDataSettings", () => ({ AccountDataSettings: () => null }));
vi.mock("../components/ApprovalRulesSettings", () => ({ ApprovalRulesSettings: () => null }));
vi.mock("../components/TrustedLinkSitesSettings", () => ({
  TrustedLinkSitesSettings: () => null,
}));
vi.mock("../components/ai/primitives", () => ({ SuccessPop: () => null }));
vi.mock("../components/ComputersUnavailableHint", () => ({
  ComputersUnavailableHint: () => null,
}));
vi.mock("../components/ComputerDeviceSettings", () => ({ ComputerDeviceSettings: () => null }));
vi.mock("../components/DesktopUpdates", () => ({ DesktopUpdateSection: () => null }));
vi.mock("../lib/auth", () => ({
  authClient: { changePassword: vi.fn(), updateUser: vi.fn(), requestPasswordReset: vi.fn() },
}));
vi.mock("../lib/i18n", () => ({
  getActiveUiLocale: () => "en",
  setUiLocale: (locale: string) => Promise.resolve(locale),
}));
vi.mock("../lib/ui-appearance", () => ({
  getUiAppearancePreference: () => "system",
  setUiAppearance: vi.fn(),
}));

import { authClient } from "../lib/auth";
import {
  COMPOSER_ENTER_TO_SEND_STORAGE_KEY,
  getComposerEnterToSend,
  setComposerEnterToSend,
} from "../lib/composer-enter-to-send-pref";
import { getRemoteImagesEnabled } from "../lib/remote-images-preference";
import { TOOL_ACTIVITY_STORAGE_KEY } from "../lib/tool-activity-preference";
import {
  GeneralSettingsPanels,
  ProfileSettingsPanel,
  UsageSettingsPanel,
} from "./AccountSettingsOverlay";

afterEach(() => {
  localStorage.clear();
});

it("flips the stored working-indicator preference from the settings toggle", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<GeneralSettingsPanels name="Jamie" />);
    });

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-testid="tool-activity-toggle"]',
    );
    if (!toggle) throw new Error("Missing tool activity toggle");
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      toggle.click();
    });

    expect(localStorage.getItem(TOOL_ACTIVITY_STORAGE_KEY)).toBe("off");
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    await act(async () => {
      toggle.click();
    });

    expect(localStorage.getItem(TOOL_ACTIVITY_STORAGE_KEY)).toBe("on");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("turns loading web images on and off from the settings toggle", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<GeneralSettingsPanels name="Jamie" />);
    });

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-testid="remote-images-toggle"]',
    );
    if (!toggle) throw new Error("Missing remote images toggle");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(getRemoteImagesEnabled()).toBe(false);

    await act(async () => {
      toggle.click();
    });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(getRemoteImagesEnabled()).toBe(true);

    await act(async () => {
      toggle.click();
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(getRemoteImagesEnabled()).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it.each([undefined, true, false])("respects the password-change policy (%s)", async (enabled) => {
  accountPolicy.passwordChangeEnabled = enabled;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<GeneralSettingsPanels name="Test" />));
    expect(container.textContent?.includes("Change password")).toBe(enabled !== false);
  } finally {
    await act(async () => root.unmount());
    accountPolicy.passwordChangeEnabled = undefined;
    vi.unstubAllGlobals();
  }
});

it("offers an account without a password a link by e-mail to choose one", async () => {
  accountPolicy.hasPassword = false;
  vi.mocked(authClient.requestPasswordReset).mockResolvedValue({ data: {}, error: null } as never);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((item) => item.textContent === label);
  try {
    await act(async () =>
      root.render(<GeneralSettingsPanels name="Test" email="sam@example.test" />),
    );
    expect(button("Change password")).toBeUndefined();
    await act(async () => button("Set password")?.click());
    expect(authClient.requestPasswordReset).toHaveBeenCalledWith({
      email: "sam@example.test",
      redirectTo: expect.stringContaining("/reset-password"),
    });
    expect(container.textContent).toContain("Check your email");
  } finally {
    await act(async () => root.unmount());
    accountPolicy.hasPassword = true;
    vi.unstubAllGlobals();
  }
});

it("does not offer to set a password when the deployment turned passwords off", async () => {
  accountPolicy.hasPassword = false;
  accountPolicy.passwordChangeEnabled = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<GeneralSettingsPanels name="Test" email="sam@example.test" />),
    );
    expect(container.textContent).not.toContain("Set password");
  } finally {
    await act(async () => root.unmount());
    accountPolicy.hasPassword = true;
    accountPolicy.passwordChangeEnabled = undefined;
    vi.unstubAllGlobals();
  }
});

it("keeps the password form closed until asked and closes it after a change", async () => {
  vi.mocked(authClient.changePassword).mockResolvedValue({ data: {}, error: null } as never);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const passwordFields = () => container.querySelectorAll('input[type="password"]');
  const setValue = (input: Element, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  try {
    await act(async () => root.render(<GeneralSettingsPanels name="Test" />));
    expect(passwordFields()).toHaveLength(0);

    const open = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Change password",
    );
    await act(async () => open?.click());
    const [current, next, confirm] = passwordFields();
    await act(async () => {
      setValue(current!, "old-password");
      setValue(next!, "new-password-123");
      setValue(confirm!, "new-password-123");
    });
    await act(async () => container.querySelector("form")?.requestSubmit());

    expect(authClient.changePassword).toHaveBeenCalledWith({
      currentPassword: "old-password",
      newPassword: "new-password-123",
      revokeOtherSessions: true,
    });
    expect(passwordFields()).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("updates the Enter preference from Settings and reflects external changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setComposerEnterToSend(true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<GeneralSettingsPanels name="Test" />);
    });
    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-testid="composer-enter-to-send-toggle"]',
    );
    if (!toggle) throw new Error("Missing Enter preference");
    expect(container.querySelector(`label[for="${toggle.id}"]`)?.textContent).toBe(
      "Send with Enter",
    );
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle.click());
    expect(getComposerEnterToSend()).toBe(false);
    expect(localStorage.getItem(COMPOSER_ENTER_TO_SEND_STORAGE_KEY)).toBe("0");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => setComposerEnterToSend(true));
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows usage totals and a per-model breakdown", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <UsageSettingsPanel
          usage={{
            runs: 2,
            inputTokens: 1200,
            outputTokens: 34,
            totalTokens: 1234,
            costUsd: 0.5,
            modelCalls: 3,
            models: [
              {
                provider: "openai",
                model: "model-a",
                modelCalls: 2,
                inputTokens: 1000,
                outputTokens: 30,
                totalTokens: 1030,
                costUsd: 0.5,
              },
              {
                provider: "local",
                model: "model-b",
                modelCalls: 1,
                inputTokens: 200,
                outputTokens: 4,
                totalTokens: 204,
                costUsd: null,
              },
            ],
          }}
        />,
      ),
    );
    expect([...container.querySelectorAll("dd")].map((node) => node.textContent)).toEqual([
      "2",
      "1,234",
      "$0.50",
    ]);
    expect(
      [...container.querySelectorAll("tbody tr")].map((row) =>
        [...row.querySelectorAll("td")].map((cell) => cell.textContent),
      ),
    ).toEqual([
      // Both are named alike, so they are one line; the cost of one is not known, so the line's is not either.
      ["Orb", "3", "1,200", "34", "—"],
    ]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows tokens per day and the usage of each bot", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const totals = { inputTokens: 10, outputTokens: 5, totalTokens: 15, costUsd: 0.1, modelCalls: 1 };
  try {
    await act(async () =>
      root.render(
        <UsageSettingsPanel
          usage={{
            runs: 2,
            ...totals,
            models: [{ provider: "openai", model: "model-a", ...totals }],
            bots: [
              { botId: "b1", botName: "Scout", botColor: "#336699", ...totals },
              { botId: null, botName: null, botColor: null, ...totals, costUsd: null },
            ],
            daily: [
              { day: "2026-12-03", totalTokens: 0, costUsd: 0 },
              { day: "2026-12-04", totalTokens: 15, costUsd: 0.1 },
            ],
          }}
        />,
      ),
    );
    expect(container.querySelectorAll('[data-testid="usage-trend"] li')).toHaveLength(2);
    const byBot = [...container.querySelectorAll("button")].find((b) => b.textContent === "Bot");
    await act(async () => byBot?.click());
    expect(
      [...container.querySelectorAll('[data-testid="usage-by-bot"] tbody tr')].map((row) =>
        [...row.querySelectorAll("td")].map((cell) => cell.textContent),
      ),
    ).toEqual([
      ["Scout", "1", "15", "$0.10"],
      ["Other", "1", "15", "—"],
    ]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("does not expose server integration configuration", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <GeneralSettingsPanels name="Jamie" />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector('a[href="/integrations/setup"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

async function renderNameEditor(name = "Alex Rivera") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const onNameSaved = vi.fn<() => Promise<void>>(async () => undefined);
  await act(async () =>
    root.render(
      <ProfileSettingsPanel name={name} email="demo@example.com" onNameSaved={onNameSaved} />,
    ),
  );
  const card = container.querySelector<HTMLElement>('[data-testid="account-card"]')!;
  const button = (label: string) =>
    [...card.querySelectorAll("button")].find((b) => b.textContent === label)!;
  await act(async () => button("Edit").click());
  const input = card.querySelector("input")!;
  return {
    card,
    input,
    button,
    onNameSaved,
    change: async (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    submit: async () =>
      act(async () => {
        card
          .querySelector("form")!
          .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      }),
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("saves a trimmed name and refreshes the account data", async () => {
  vi.mocked(authClient.updateUser).mockResolvedValue({ data: { status: true }, error: null });
  const editor = await renderNameEditor();
  try {
    expect(editor.input.value).toBe("Alex Rivera");
    expect(editor.input.maxLength).toBe(80);
    await editor.change("  Sam Rivera  ");
    await editor.submit();
    expect(authClient.updateUser).toHaveBeenCalledWith({ name: "Sam Rivera" });
    expect(editor.onNameSaved).toHaveBeenCalledOnce();
    expect(editor.card.querySelector("input")).toBeNull();
  } finally {
    await editor.cleanup();
  }
});

it("closes an unchanged name without saving", async () => {
  vi.mocked(authClient.updateUser).mockClear();
  const editor = await renderNameEditor();
  try {
    await editor.change("  Alex Rivera  ");
    await editor.submit();
    expect(authClient.updateUser).not.toHaveBeenCalled();
    expect(editor.onNameSaved).not.toHaveBeenCalled();
    expect(editor.card.querySelector("input")).toBeNull();
    expect(editor.card.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await editor.cleanup();
  }
});

it.each(["button", "Escape"])("cancels a name edit with %s without saving", async (method) => {
  vi.mocked(authClient.updateUser).mockClear();
  const editor = await renderNameEditor();
  try {
    await editor.change("Discard me");
    await act(async () => {
      if (method === "button") editor.button("Cancel").click();
      else
        editor.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(editor.card.querySelector("input")).toBeNull();
    expect(editor.card.textContent).toContain("Alex Rivera");
    expect(authClient.updateUser).not.toHaveBeenCalled();
    await act(async () => editor.button("Edit").click());
    expect(editor.card.querySelector("input")!.value).toBe("Alex Rivera");
  } finally {
    await editor.cleanup();
  }
});

it.each(["__AbCdEfGh__", "demo", "demo@example.com"])(
  "starts hidden name %s empty and rejects invalid submissions",
  async (name) => {
    vi.mocked(authClient.updateUser).mockClear();
    const editor = await renderNameEditor(name);
    try {
      expect(editor.input.value).toBe("");
      expect(editor.button("Save").disabled).toBe(true);
      for (const value of ["", "   ", "x".repeat(81)]) {
        await editor.change(value);
        await editor.submit();
      }
      expect(authClient.updateUser).not.toHaveBeenCalled();
      expect(editor.onNameSaved).not.toHaveBeenCalled();
    } finally {
      await editor.cleanup();
    }
  },
);

it.each(["💬", "__AbCdEfGh__"])(
  "rejects unsupported name %s without losing the current name",
  async (name) => {
    vi.mocked(authClient.updateUser).mockClear();
    const editor = await renderNameEditor();
    try {
      await editor.change(name);
      await editor.submit();
      expect(authClient.updateUser).not.toHaveBeenCalled();
      expect(editor.onNameSaved).not.toHaveBeenCalled();
      expect(editor.input.value).toBe(name);
      expect(editor.card.querySelector('[role="alert"]')?.textContent).toBe(
        "Could not update name",
      );
      await act(async () => editor.button("Cancel").click());
      expect(editor.card.textContent).toContain("Alex Rivera");
    } finally {
      await editor.cleanup();
    }
  },
);

it.each(["response", "network"])(
  "keeps the draft and shows an inline %s error",
  async (failure) => {
    if (failure === "network")
      vi.mocked(authClient.updateUser).mockRejectedValue(new Error("offline"));
    else
      vi.mocked(authClient.updateUser).mockResolvedValue({
        data: null,
        error: { status: 500, statusText: "Server error" },
      });
    const editor = await renderNameEditor();
    try {
      await editor.change("Sam Rivera");
      await editor.submit();
      expect(editor.card.querySelector('[role="alert"]')?.textContent).toBe(
        "Could not update name",
      );
      expect(editor.input.value).toBe("Sam Rivera");
      expect(editor.button("Save").disabled).toBe(false);
      expect(editor.onNameSaved).not.toHaveBeenCalled();
    } finally {
      await editor.cleanup();
    }
  },
);

it("closes the name editor before refresh finishes and ignores a refresh failure", async () => {
  vi.mocked(authClient.updateUser).mockResolvedValue({ data: { status: true }, error: null });
  const editor = await renderNameEditor();
  let rejectRefresh!: (error: Error) => void;
  editor.onNameSaved.mockImplementation(
    () =>
      new Promise<void>((_resolve, reject) => {
        rejectRefresh = reject;
      }),
  );
  try {
    await editor.change("Sam Rivera");
    await editor.submit();
    expect(authClient.updateUser).toHaveBeenCalledWith({ name: "Sam Rivera" });
    expect(editor.onNameSaved).toHaveBeenCalledOnce();
    expect(editor.card.querySelector("input")).toBeNull();
    expect(editor.button("Edit").disabled).toBe(false);
    await act(async () => rejectRefresh(new Error("offline")));
    expect(editor.card.querySelector("input")).toBeNull();
    expect(editor.card.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await editor.cleanup();
  }
});

it("shows the platform credits left and when they renew, apart from AI usage", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <UsageSettingsPanel
        usage={null}
        credits={{
          monthlyAllowance: 100,
          monthlyRemaining: 60,
          topup: 25,
          total: 85,
          resetsAt: "2026-12-01T03:00:00.000Z",
        }}
      />,
    ),
  );
  const card = host.querySelector('[data-testid="platform-credits"]')!;
  expect(card.textContent).toContain("Credits");
  expect(card.textContent).toContain(
    "Credits belong to the workspace. Private spaces spend from the same allowance.",
  );
  expect(card.textContent).toContain("85");
  expect(card.textContent).toContain("Monthly 60 · Top-ups 25");
  expect(card.textContent).toContain("Renews Dec 1");
  await act(async () => root.unmount());
});

it("shows what is left of the month's allowance as a bar that warns when it runs low", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = async (monthlyRemaining: number) =>
    act(async () =>
      root.render(
        <UsageSettingsPanel
          usage={null}
          credits={{
            monthlyAllowance: 100,
            monthlyRemaining,
            topup: 25,
            total: monthlyRemaining + 25,
            resetsAt: "2026-12-01T03:00:00.000Z",
          }}
        />,
      ),
    );
  await render(60);
  const meter = host.querySelector('[role="meter"]');
  expect(meter?.getAttribute("aria-label")).toBe("Credits");
  expect(meter?.getAttribute("aria-valuenow")).toBe("60");
  expect(meter?.getAttribute("aria-valuemax")).toBe("100");
  expect(host.querySelector('[data-slot="meter-indicator"]')?.className).not.toContain(
    "bg-warning",
  );
  await render(12);
  expect(host.querySelector('[data-slot="meter-indicator"]')?.className).toContain("bg-warning");
  await act(async () => root.unmount());
});

it("draws no bar when the plan gives no monthly allowance", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <UsageSettingsPanel
        usage={null}
        credits={{
          monthlyAllowance: 0,
          monthlyRemaining: 0,
          topup: 40,
          total: 40,
          resetsAt: "2026-12-01T03:00:00.000Z",
        }}
      />,
    ),
  );
  expect(host.querySelector('[role="meter"]')).toBeNull();
  expect(host.textContent).toContain("Monthly 0 · Top-ups 40");
  await act(async () => root.unmount());
});

it("adds up the lines of models the product names alike, so one name is one line", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const figures = { inputTokens: 100, outputTokens: 10, totalTokens: 110, costUsd: 0.25 };
  await act(async () =>
    root.render(
      <UsageSettingsPanel
        usage={{
          runs: 3,
          inputTokens: 300,
          outputTokens: 30,
          modelCalls: 9,
          models: [
            { provider: "openai", model: "model-a", modelCalls: 5, ...figures },
            { provider: "anthropic", model: "model-b", modelCalls: 3, ...figures },
            { provider: "voice-x", model: "tts-1", modelCalls: 1, ...figures },
          ],
        }}
      />,
    ),
  );
  const rows = [...host.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].map((cell) => cell.textContent),
  );
  expect(rows).toEqual([["Orb", "9", "300", "30", "$0.75"]]);
  await act(async () => root.unmount());
});

it("names the renewal day as it is in Brasília, not in UTC", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <UsageSettingsPanel
        usage={null}
        credits={{
          monthlyAllowance: 100,
          monthlyRemaining: 60,
          topup: 25,
          total: 85,
          // Still November 30 at 23:00 in Brasília, already December in UTC.
          resetsAt: "2026-12-01T02:00:00.000Z",
        }}
      />,
    ),
  );
  expect(host.querySelector('[data-testid="platform-credits"]')!.textContent).toContain("Nov 30");
  await act(async () => root.unmount());
});

it("says there are no credits, and when they come back, instead of a zero", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <UsageSettingsPanel
        usage={null}
        credits={{
          monthlyAllowance: 100,
          monthlyRemaining: 0,
          topup: 0,
          total: 0,
          resetsAt: "2026-12-01T03:00:00.000Z",
        }}
      />,
    ),
  );
  const card = host.querySelector('[data-testid="platform-credits"]')!;
  expect(card.textContent).toContain("No credits. Renews Dec 1");
  expect(card.textContent).not.toContain("Monthly");
  await act(async () => root.unmount());
});

it("says so when the credits could not be loaded", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<UsageSettingsPanel usage={null} creditsError />));
  expect(host.querySelector('[data-testid="platform-credits"] [role="alert"]')?.textContent).toBe(
    "Could not load credits",
  );
  await act(async () => root.unmount());
});

it("shows nothing about credits before they load and when nothing failed", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<UsageSettingsPanel usage={null} />));
  expect(host.querySelector('[data-testid="platform-credits"]')).toBeNull();
  await act(async () => root.unmount());
});

it("does not render Tokens or Cost when the totals are unknown", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <UsageSettingsPanel
          usage={{
            runs: 2,
            inputTokens: null,
            outputTokens: null,
            totalTokens: null,
            costUsd: null,
            modelCalls: 1,
            models: [
              {
                provider: "local",
                model: "model-b",
                modelCalls: 1,
                inputTokens: null,
                outputTokens: null,
                totalTokens: null,
                costUsd: null,
              },
            ],
          }}
        />,
      ),
    );
    expect([...container.querySelectorAll("dt")].map((node) => node.textContent)).toEqual(["Runs"]);
    expect([...container.querySelectorAll("dd")].map((node) => node.textContent)).toEqual(["2"]);
    expect([...container.querySelectorAll("thead th")].map((cell) => cell.textContent)).toEqual([
      "Model",
      "Calls",
    ]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows the person on top, with name, photo and language in Profile (OpenBot profile tab)", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<ProfileSettingsPanel name="Alex Rivera" email="demo@example.com" />),
    );
    const hero = container.querySelector('[aria-label="Your profile"]')!;
    expect(hero.textContent).toContain("Alex Rivera");
    expect(hero.textContent).toContain("demo@example.com");
    expect(container.querySelector('[data-testid="account-card"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="ui-locale-select"]')).not.toBeNull();
    await act(async () =>
      root.render(<GeneralSettingsPanels name="Alex Rivera" email="demo@example.com" />),
    );
    expect(container.querySelector('[data-testid="account-card"]')).toBeNull();
    expect(container.querySelector('[data-testid="ui-locale-select"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
