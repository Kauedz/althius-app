// @vitest-environment jsdom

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

import { StepManualSend } from "./step-manual-send";

const contact = {
  email: "ana@acme.example",
  phone: "+55 11 99999-8888",
  linkedinUrl: "https://www.linkedin.com/in/ana",
};

const data = {
  account: { name: "Acme Cargas" },
  contact: { name: "Ana Souza", email: contact.email },
  sender: { name: "Rui Alves" },
};

const email = {
  channel: "email" as const,
  linkedinKind: "message" as const,
  subject: "Hello {{primeiro_nome}}",
  body: "Hi {{primeiro_nome}}, it's {{remetente.nome}}.",
};

let container: HTMLDivElement;
let root: Root;
let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function show(
  step: Parameters<typeof StepManualSend>[0]["step"],
  options: { contact?: typeof contact | undefined; onSent?: () => Promise<void> } = {},
) {
  const onSent = options.onSent ?? vi.fn(async () => {});
  act(() =>
    root.render(
      <StepManualSend
        step={step}
        contact={"contact" in options ? options.contact : contact}
        data={data}
        onSent={onSent}
      />,
    ),
  );
  return onSent;
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label);
const link = () => container.querySelector("a");

describe("StepManualSend", () => {
  it("opens the e-mail app with the variables filled in", () => {
    show(email);
    expect(link()?.getAttribute("href")).toBe(
      "mailto:ana@acme.example?subject=Hello%20Ana&body=Hi%20Ana%2C%20it's%20Rui%20Alves.",
    );
  });

  it("opens the WhatsApp chat and copies the other blocks one at a time", async () => {
    show({
      channel: "whatsapp",
      linkedinKind: "message",
      subject: "",
      body: "Hi Ana!\n\nSaw your launch.\n\nGot a minute?",
    });
    expect(link()?.getAttribute("href")).toBe("https://wa.me/5511999998888?text=Hi%20Ana!");
    expect(button("Copy block 1")).toBeUndefined();
    await act(async () => button("Copy block 3")?.click());
    expect(writeText).toHaveBeenCalledWith("Got a minute?");
  });

  it("opens the profile and copies the message for LinkedIn", async () => {
    show({
      channel: "linkedin",
      linkedinKind: "message",
      subject: "",
      body: "Hi {{primeiro_nome}}",
    });
    expect(link()?.getAttribute("href")).toBe(contact.linkedinUrl);
    await act(async () => link()?.click());
    expect(writeText).toHaveBeenCalledWith("Hi Ana");
  });

  it("opens the profile and copies nothing for a plain connection request", async () => {
    show({ channel: "linkedin", linkedinKind: "connection", subject: "", body: "" });
    await act(async () => link()?.click());
    expect(writeText).not.toHaveBeenCalled();
  });

  it("says so when the contact has no address for the channel", () => {
    show(email, { contact: { ...contact, email: null as never } });
    expect(link()).toBeNull();
    expect(container.textContent).toContain("No address for this contact");
  });

  it("holds a step whose variable has no value rather than opening it with the braces", () => {
    show({ ...email, body: "Hi {{contact.nickname}}" });
    expect(link()).toBeNull();
    expect(container.textContent).toContain("Fill in the missing variables first");
  });

  it("records the step as sent", async () => {
    const onSent = show(email);
    await act(async () => button("Mark as sent")?.click());
    expect(onSent).toHaveBeenCalled();
  });

  it("says when it could not record the step", async () => {
    show(email, {
      onSent: vi.fn(async () => {
        throw new Error("nope");
      }),
    });
    await act(async () => button("Mark as sent")?.click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});
