import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CelestialBody } from "./celestial-body.js";
import { SinalAvatar } from "./sinal-avatar.js";

describe("CelestialBody", () => {
  it("draws the Sinal whatever body it is given", () => {
    const sinal = renderToString(<SinalAvatar color="#3B82F6" size={48} activity="idle" />);
    expect(renderToString(<CelestialBody body="earth" color="#3B82F6" size={48} />)).toBe(sinal);
    expect(renderToString(<CelestialBody body="ringed" color="#3B82F6" size={48} />)).toBe(sinal);
  });

  it("marks a working bot", () => {
    const working = renderToString(<CelestialBody color="#3B82F6" working />);
    expect(working).toBe(renderToString(<SinalAvatar color="#3B82F6" activity="working" />));
    expect(working).not.toBe(renderToString(<CelestialBody color="#3B82F6" />));
  });
});
