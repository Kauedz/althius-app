// @vitest-environment jsdom

import type { Candidate } from "@althius/contracts";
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

import { DiscoveryMap } from "./discovery-map";

const company = (
  id: string,
  name: string,
  location: Candidate["location"],
  over: Partial<Candidate> = {},
): Candidate => ({
  id,
  name,
  domain: `${id}.example`,
  legalIdentifier: null,
  segment: "Logística",
  location,
  reason: null,
  source: "bot",
  status: "new",
  accountId: null,
  createdByBotId: null,
  createdByUserId: null,
  createdAt: "2026-11-06T12:00:00.000Z",
  ...over,
});
const at = (city: string, state: string): Candidate["location"] => ({
  city,
  state,
  country: "BR",
  source: "manual",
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

async function show(candidates: Candidate[], onOpen = vi.fn()) {
  await act(async () =>
    root.render(
      <DiscoveryMap
        candidates={candidates}
        selected={undefined}
        onSelect={vi.fn()}
        onOpen={onOpen}
        onLocate={vi.fn(async () => {})}
      />,
    ),
  );
  // The city coordinates are read on demand.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
  return onOpen;
}

const pin = (name: string) =>
  container.querySelector<SVGGElement>(`svg [role="button"][aria-label="${name}"]`);
const hover = (target: Element | null) =>
  act(async () => {
    target?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    target?.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
    target?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 40, clientY: 40 }));
  });

describe("the pins of the map", () => {
  it("puts a pin on the city of each company, with no count where the pins already say it", async () => {
    await show([
      company("a", "Acme Cargas", at("Recife", "PE")),
      company("b", "Beta Obras", at("Campinas", "SP")),
    ]);
    expect(pin("Acme Cargas")).not.toBeNull();
    expect(pin("Beta Obras")).not.toBeNull();
    expect(container.querySelectorAll("svg text")).toHaveLength(0);
  });

  it("uses the exact point when an address gave one", async () => {
    await show([
      company("a", "Acme", {
        city: "Recife",
        state: "PE",
        country: "BR",
        source: "manual",
        latitude: -8.1,
        longitude: -34.9,
      }),
    ]);
    expect(pin("Acme")?.getAttribute("transform")).toBe("translate(-34900 8100)");
  });

  it("keeps companies of one city apart so none hides another", async () => {
    await show([
      company("a", "Acme", at("Recife", "PE")),
      company("b", "Beta", at("Recife", "PE")),
      company("c", "Gama", at("Recife", "PE")),
    ]);
    const spots = ["Acme", "Beta", "Gama"].map((name) => pin(name)?.getAttribute("transform"));
    expect(new Set(spots).size).toBe(3);
  });

  it("shows the company when the pointer is over its pin: logo, name, site, city, segment and signal", async () => {
    await show([
      company("a", "Acme Cargas", at("Recife", "PE"), {
        evidence: {
          typeId: "abertura-de-vagas",
          phrase: "Analista de comércio exterior",
          source: "vagas",
          url: "https://jobs.example/1",
          publishedAt: new Date().toISOString(),
        },
      }),
    ]);
    await hover(pin("Acme Cargas"));
    const card = container.querySelector('[role="tooltip"]');
    expect(card?.textContent).toContain("Acme Cargas");
    expect(card?.textContent).toContain("a.example");
    expect(card?.textContent).toContain("Recife - PE");
    expect(card?.textContent).toContain("Logística");
    expect(card?.textContent).toContain("Analista de comércio exterior");
  });

  it("opens the company on a click", async () => {
    const onOpen = await show([company("a", "Acme", at("Recife", "PE"))]);
    await act(async () => pin("Acme")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onOpen).toHaveBeenCalledWith("a");
  });

  it("counts a company that has a state but no known city on its state, since it has no pin", async () => {
    await show([company("a", "Sem Cidade", { state: "PE", country: "BR", source: "manual" })]);
    expect(pin("Sem Cidade")).toBeNull();
    expect(container.querySelector('svg [aria-label="PE: 1 company"]')).not.toBeNull();
    expect(container.querySelector("svg text")?.textContent).toBe("1");
  });

  it("lists a company with no place under the map, never left out, with a CEP to place it", async () => {
    await show([company("a", "Acme", at("Recife", "PE")), company("b", "Gama Sem Lugar", null)]);
    const box = container.querySelector("details");
    expect(box?.textContent).toContain("No location · 1");
    expect(box?.textContent).toContain("Gama Sem Lugar");
    expect(box?.querySelector('input[aria-label="CEP of Gama Sem Lugar"]')).not.toBeNull();
  });

  it("has no list of companies without a place when every company has one", async () => {
    await show([company("a", "Acme", at("Recife", "PE"))]);
    expect(container.querySelector("details")).toBeNull();
  });

  it("says how many companies are on the map, and draws the pins thin: a stem and a small head", async () => {
    await show([
      company("a", "Acme", at("Recife", "PE")),
      company("b", "Beta", at("Campinas", "SP")),
    ]);
    expect(container.textContent).toContain("2 companies on the map");
    const drawn = pin("Acme");
    expect(drawn?.querySelector("line")).not.toBeNull();
    expect(drawn?.querySelectorAll("circle")).toHaveLength(3);
  });
});
