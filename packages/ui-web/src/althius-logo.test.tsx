// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AlthiusLogo, AlthiusMark } from "./althius-logo.js";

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
});

const show = (node: ReactNode) => act(async () => root.render(node));

it("renders an accessible Althius mark", async () => {
  await show(<AlthiusMark />);
  const svg = host.querySelector("svg");
  expect(svg?.getAttribute("role")).toBe("img");
  expect(svg?.getAttribute("aria-label")).toBe("Althius");
});

it("draws the wordmark only in the full logo", async () => {
  await show(<AlthiusMark />);
  expect(host.textContent).not.toContain("ALTHIUS");
  await show(<AlthiusLogo />);
  expect(host.textContent).toContain("ALTHIUS");
  expect(host.querySelector("svg")?.getAttribute("aria-label")).toBe("Althius");
});

it("colors the dot with the primary token", async () => {
  await show(<AlthiusLogo />);
  expect(host.querySelector("circle")?.getAttribute("fill")).toBe("var(--primary)");
  expect(host.querySelector("path")?.getAttribute("fill")).toBe("currentColor");
  expect(host.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
});
