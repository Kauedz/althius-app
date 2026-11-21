import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SinalAvatar } from "./sinal-avatar.js";

const html = (props: Parameters<typeof SinalAvatar>[0]) =>
  renderToString(<SinalAvatar {...props} />);
const planets = (out: string) => [...out.matchAll(/class="pl"/g)].length;

describe("SinalAvatar", () => {
  it("draws 1, 2 and 3 planets by tier, with an orbit line only when large", () => {
    expect(planets(html({ color: "#3B82F6", size: 16 }))).toBe(1);
    expect(planets(html({ color: "#3B82F6", size: 24 }))).toBe(1);
    expect(planets(html({ color: "#3B82F6", size: 32 }))).toBe(2);
    expect(html({ color: "#3B82F6", size: 32 })).not.toContain("orbit-line");
    expect(planets(html({ color: "#3B82F6", size: 48 }))).toBe(3);
    expect(html({ color: "#3B82F6", size: 48 })).toContain("orbit-line");
  });

  it("outlines white and amber orbs only", () => {
    expect(html({ color: "#FFFFFF" })).toContain("core pale");
    expect(html({ color: "#EAB308" })).toContain("core pale");
    expect(html({ color: "#3B82F6" })).not.toContain("core pale");
  });

  it("keeps the error state in the destructive token via CSS and sets data-state", () => {
    expect(html({ color: "#3B82F6", activity: "error" })).toContain('data-state="erro"');
  });

  it("uses flat fills only", () => {
    expect(html({ color: "#3B82F6", size: 48 })).not.toMatch(/Gradient|filter/);
  });
});
