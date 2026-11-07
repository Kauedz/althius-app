// @vitest-environment jsdom

import type { AccountLocation } from "@althius/contracts";
import { AccountLocationSchema } from "@althius/contracts";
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

import { AccountLocationSection } from "./account-location";

const located: AccountLocation = AccountLocationSchema.parse({
  street: "Avenida Paulista",
  number: "1000",
  district: "Bela Vista",
  city: "São Paulo",
  state: "SP",
  postalCode: "01310100",
  latitude: -23.56,
  longitude: -46.65,
  source: "postal_code",
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function show(
  props: {
    location?: AccountLocation | null;
    legalIdentifier?: string | null;
    onSave?: (input: unknown) => Promise<void>;
    onLookup?: (postalCode: string) => Promise<AccountLocation | null>;
    onCompleteFromRegistry?: () => Promise<void>;
  } = {},
) {
  const handlers = {
    onSave: props.onSave ?? vi.fn(async () => {}),
    onLookup: props.onLookup ?? vi.fn(async () => null),
    onCompleteFromRegistry: props.onCompleteFromRegistry ?? vi.fn(async () => {}),
  };
  act(() =>
    root.render(
      <AccountLocationSection
        location={props.location === undefined ? located : props.location}
        legalIdentifier={props.legalIdentifier ?? null}
        onSave={handlers.onSave as never}
        onLookup={handlers.onLookup}
        onCompleteFromRegistry={handlers.onCompleteFromRegistry}
      />,
    ),
  );
  return handlers;
}

function setValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const field = (label: string) =>
  container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`) as HTMLInputElement;
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((item) => item.textContent === label);

describe("AccountLocationSection with an address", () => {
  it("shows the address in lines and the sketch of Brazil with the pin", () => {
    show();
    const lines = [...container.querySelectorAll("address span")].map((line) => line.textContent);
    expect(lines).toEqual([
      "Avenida Paulista, 1000",
      "Bela Vista",
      "São Paulo - SP",
      "01310-100",
      "BR",
    ]);
    const map = container.querySelector('svg[role="img"]');
    expect(map?.getAttribute("aria-label")).toBe("Map of Brazil");
    expect(map?.querySelectorAll("circle")).toHaveLength(3);
  });

  it("opens the address in Google Maps, Apple Maps and Waze", () => {
    show();
    const links = [...container.querySelectorAll("a")].map((link) => [
      link.textContent,
      link.getAttribute("href"),
    ]);
    expect(links.map((link) => link[0])).toEqual(["Google Maps", "Apple Maps", "Waze"]);
    expect(links[0]?.[1]).toContain("https://www.google.com/maps/search/?api=1&query=");
    expect(links[1]?.[1]).toContain("https://maps.apple.com/?q=");
    expect(links[2]?.[1]).toContain("https://waze.com/ul?q=");
  });

  it("draws no pin when there is no point, but still fills in the state", () => {
    show({ location: { ...located, latitude: undefined, longitude: undefined } });
    expect(container.querySelectorAll("svg circle")).toHaveLength(0);
    expect(container.querySelectorAll("svg path.fill-primary\\/20")).toHaveLength(1);
  });

  it("opens the form with what is saved and saves what is typed", async () => {
    const { onSave } = show();
    await act(async () => button("Edit")?.click());
    expect(field("Street").value).toBe("Avenida Paulista");
    expect(field("CEP").value).toBe("01310-100");
    await act(async () => setValue(field("Number"), "1100"));
    await act(async () =>
      container
        .querySelector("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ number: "1100" }));
    expect(container.querySelector("form")).toBeNull();
  });
});

describe("AccountLocationSection without an address", () => {
  it("says there is no address and offers the CEP, with no map", () => {
    show({ location: null });
    expect(container.textContent).toContain("No address yet.");
    expect(field("CEP")).not.toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(button("Complete from CNPJ")).toBeUndefined();
  });

  it("offers to complete from the CNPJ when the account has one", async () => {
    const { onCompleteFromRegistry } = show({ location: null, legalIdentifier: "11222333000181" });
    await act(async () => button("Complete from CNPJ")?.click());
    expect(onCompleteFromRegistry).toHaveBeenCalledTimes(1);
  });

  it("looks the CEP up and fills the form to be checked, without saving", async () => {
    const onLookup = vi.fn(async () => located);
    const { onSave } = show({ location: null, onLookup });
    await act(async () => setValue(field("CEP"), "01310-100"));
    await act(async () => button("Look up")?.click());
    expect(onLookup).toHaveBeenCalledWith("01310100");
    expect(field("Street").value).toBe("Avenida Paulista");
    expect(field("City").value).toBe("São Paulo");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("keeps Look up off until the CEP has eight digits", async () => {
    show({ location: null });
    expect(button("Look up")?.hasAttribute("disabled")).toBe(true);
    await act(async () => setValue(field("CEP"), "0131"));
    expect(button("Look up")?.hasAttribute("disabled")).toBe(true);
    await act(async () => setValue(field("CEP"), "01310100"));
    expect(button("Look up")?.hasAttribute("disabled")).toBe(false);
  });

  it("says so when the CEP is unknown and lets the address be typed", async () => {
    show({ location: null, onLookup: vi.fn(async () => null) });
    await act(async () => setValue(field("CEP"), "00000000"));
    await act(async () => button("Look up")?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "No address found for this CEP. You can type it.",
    );
    expect(field("Street")).not.toBeNull();
  });

  it("says so when saving fails and keeps what was typed", async () => {
    show({
      location: null,
      onSave: vi.fn(async () => {
        throw new Error("down");
      }),
    });
    await act(async () => setValue(field("City"), "Recife"));
    await act(async () =>
      container
        .querySelector("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't do that. Try again.",
    );
    expect(field("City").value).toBe("Recife");
  });
});
