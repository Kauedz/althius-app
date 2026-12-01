// @vitest-environment jsdom

import type { MatrixLoginState } from "@althius/contracts";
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

import { BridgeConnectDialog } from "./bridge-connect-dialog";

const qr = (stepId: string, data: string): MatrixLoginState => ({
  status: "qr",
  loginId: "L1",
  stepId,
  qr: data,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function setup(wait: (...args: unknown[]) => Promise<MatrixLoginState>) {
  const api = {
    start: vi.fn(async () => qr("S1", "code-1")),
    wait: vi.fn(wait),
    submit: vi.fn(async (..._args: unknown[]) => ({ status: "connected" }) as MatrixLoginState),
    cancel: vi.fn(async () => {}),
  };
  const onConnected = vi.fn();
  const onOpenChange = vi.fn();
  return { api, onConnected, onOpenChange };
}

async function show(options: ReturnType<typeof setup>) {
  await act(async () =>
    root.render(
      <BridgeConnectDialog
        channel="whatsapp"
        open
        onOpenChange={options.onOpenChange}
        api={options.api}
        onConnected={options.onConnected}
      />,
    ),
  );
}

const button = (label: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent === label);
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

describe("BridgeConnectDialog", () => {
  it("asks for the acceptance of the risk before anything starts", async () => {
    const options = setup(() => new Promise(() => {}));
    await show(options);
    expect(document.body.textContent).toContain("at your own risk");
    expect(options.api.start).not.toHaveBeenCalled();
    expect(document.body.querySelector('svg[role="img"]')).toBeNull();
  });

  it("starts the login after the acceptance and shows the code to scan", async () => {
    const options = setup(() => new Promise(() => {}));
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    expect(options.api.start).toHaveBeenCalledWith("whatsapp");
    expect(document.body.querySelector('svg[role="img"]')).not.toBeNull();
    expect(document.body.textContent).not.toContain("at your own risk");
  });

  it("waits on the login and finishes when it is connected", async () => {
    const options = setup(async () => ({ status: "connected" }));
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    await settle();
    expect(options.api.wait).toHaveBeenCalledWith("whatsapp", "L1", "S1");
    expect(options.onConnected).toHaveBeenCalled();
    expect(options.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("follows a refreshed code, asking again with its step", async () => {
    let calls = 0;
    const options = setup(async () => {
      calls += 1;
      if (calls === 1) return qr("S2", "code-2");
      return new Promise(() => {});
    });
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    await settle();
    expect(options.api.wait).toHaveBeenNthCalledWith(1, "whatsapp", "L1", "S1");
    expect(options.api.wait).toHaveBeenNthCalledWith(2, "whatsapp", "L1", "S2");
  });

  it("gives the login up when the person cancels while the code is shown", async () => {
    const options = setup(() => new Promise(() => {}));
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    await act(async () => button("Cancel")?.click());
    expect(options.api.cancel).toHaveBeenCalledWith("whatsapp", "L1");
    expect(options.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("starts nothing when the person cancels at the notice", async () => {
    const options = setup(() => new Promise(() => {}));
    await show(options);
    await act(async () => button("Cancel")?.click());
    expect(options.api.start).not.toHaveBeenCalled();
    expect(options.api.cancel).not.toHaveBeenCalled();
  });

  it("says so when the login cannot start", async () => {
    const options = setup(() => new Promise(() => {}));
    options.api.start.mockRejectedValueOnce(new Error("nope"));
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
  });
});

describe("a login that asks for fields", () => {
  const fields = [
    { id: "identifier", label: "Email or phone number", secret: false },
    { id: "password", label: "Password", secret: true },
  ];
  const asksForFields = (options: ReturnType<typeof setup>) =>
    options.api.start.mockResolvedValueOnce({
      status: "input",
      loginId: "L1",
      stepId: "S1",
      fields,
    } as never);
  const type = async (label: string, value: string) => {
    const input = document.body.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
    if (!input) throw new Error(`${label} missing`);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  it("shows a field for each question, hiding the secret ones", async () => {
    const options = setup(() => new Promise(() => {}));
    asksForFields(options);
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    expect(
      document.body.querySelector<HTMLInputElement>('[aria-label="Email or phone number"]')?.type,
    ).toBe("text");
    expect(document.body.querySelector<HTMLInputElement>('[aria-label="Password"]')?.type).toBe(
      "password",
    );
    expect(document.body.querySelector('svg[role="img"]')).toBeNull();
    expect(button("Connect")?.disabled).toBe(true);
  });

  it("sends the answers and finishes when the login is connected", async () => {
    const options = setup(() => new Promise(() => {}));
    asksForFields(options);
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    await type("Email or phone number", "ana@acme.example");
    await type("Password", "pw");
    await act(async () => button("Connect")?.click());
    expect(options.api.submit).toHaveBeenCalledWith("whatsapp", "L1", "S1", {
      identifier: "ana@acme.example",
      password: "pw",
    });
    expect(options.onConnected).toHaveBeenCalled();
  });

  it("clears what was typed and says so when the answer is refused", async () => {
    const options = setup(() => new Promise(() => {}));
    asksForFields(options);
    options.api.submit.mockRejectedValueOnce(new Error("wrong"));
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    await type("Email or phone number", "ana@acme.example");
    await type("Password", "pw");
    await act(async () => button("Connect")?.click());
    expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.body.querySelector<HTMLInputElement>('[aria-label="Password"]')?.value).toBe(
      "",
    );
  });

  it("transitions into LinkedIn browser cookies when credentials trigger verification and submits li_at + JSESSIONID", async () => {
    const options = setup(() => new Promise(() => {}));
    options.api.start = vi.fn().mockResolvedValueOnce({
      status: "input",
      loginId: "L1",
      stepId: "fi.mau.linkedin.login.credentials",
      fields: [
        { id: "identifier", label: "Email or phone number", secret: false },
        { id: "password", label: "Password", secret: true },
      ],
    });
    options.api.submit = vi
      .fn()
      .mockResolvedValueOnce({
        status: "input",
        loginId: "L1",
        stepId: "fi.mau.linkedin.login.enter_cookies",
        fields: [{ id: "cookies", label: "Browser cookies or cURL", secret: true }],
      })
      .mockResolvedValueOnce({ status: "connected" });

    await act(async () =>
      root.render(
        <BridgeConnectDialog
          channel="linkedin"
          open
          onOpenChange={options.onOpenChange}
          api={options.api}
          onConnected={options.onConnected}
        />,
      ),
    );
    await act(async () => button("I understand, connect")?.click());
    await type("Email or phone number", "ana@acme.example");
    await type("Password", "pw");
    await act(async () => button("Connect")?.click());

    await type("li_at", "AQEDA_TOKEN");
    await type("JSESSIONID", '"ajax:123"');
    await act(async () => button("Connect")?.click());
    expect(options.api.submit).toHaveBeenLastCalledWith(
      "linkedin",
      "L1",
      "fi.mau.linkedin.login.enter_cookies",
      { li_at: "AQEDA_TOKEN", jsessionid: '"ajax:123"' },
    );
    expect(options.onConnected).toHaveBeenCalled();
  });

  it("maps known bridge prompts to localized labels and keeps unknown labels as sent", async () => {
    const options = setup(() => new Promise(() => {}));
    options.api.start = vi.fn().mockResolvedValueOnce({
      status: "input",
      loginId: "L1",
      stepId: "fi.mau.linkedin.login.pin",
      fields: [
        { id: "pin", label: "PIN", secret: true },
        { id: "custom_prompt", label: "Security question", secret: false },
      ],
    });
    await show(options);
    await act(async () => button("I understand, connect")?.click());
    expect(
      document.body.querySelector<HTMLInputElement>('[aria-label="Verification code"]'),
    ).not.toBeNull();
    expect(
      document.body.querySelector<HTMLInputElement>('[aria-label="Security question"]'),
    ).not.toBeNull();
  });
});
