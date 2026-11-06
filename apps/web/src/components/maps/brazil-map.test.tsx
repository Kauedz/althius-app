// @vitest-environment jsdom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BRAZIL_STATE_CODES,
  BRAZIL_STATE_PATHS,
  projectBrazil,
} from "../../lib/maps/brazil-states";
import { BrazilMap, stateCodeOf } from "./brazil-map";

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

describe("the states of Brazil", () => {
  it("has an outline for each of the 27 states", () => {
    expect(BRAZIL_STATE_CODES).toHaveLength(27);
    for (const code of BRAZIL_STATE_CODES)
      expect(BRAZIL_STATE_PATHS[code].startsWith("M")).toBe(true);
  });

  it("puts a point where its longitude and latitude say, with north up", () => {
    expect(projectBrazil(-23.5, -46.6)).toEqual({ x: -46600, y: 23500 });
  });

  it("reads a state code in any case and ignores what is not one", () => {
    expect(stateCodeOf("sp")).toBe("SP");
    expect(stateCodeOf(" PE ")).toBe("PE");
    expect(stateCodeOf("São Paulo")).toBeUndefined();
    expect(stateCodeOf(undefined)).toBeUndefined();
  });
});

describe("BrazilMap", () => {
  it("draws every state and fills only the highlighted one", () => {
    act(() => root.render(<BrazilMap label="Brasil" highlight="SP" />));
    expect(container.querySelectorAll("path")).toHaveLength(27);
    expect(container.querySelectorAll("path.fill-primary\\/20")).toHaveLength(1);
    expect(container.querySelector("svg")?.getAttribute("aria-label")).toBe("Brasil");
  });

  it("draws a pin for each point, with its label for a screen reader", () => {
    act(() =>
      root.render(
        <BrazilMap label="Brasil" pins={[{ latitude: -8.05, longitude: -34.9, label: "Acme" }]} />,
      ),
    );
    expect(container.querySelectorAll("circle")).toHaveLength(2);
    expect(container.querySelector("title")?.textContent).toBe("Acme");
  });
});
