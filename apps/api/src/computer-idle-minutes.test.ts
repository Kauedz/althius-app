import { afterEach, describe, expect, it } from "vitest";
import { computerIdleMinutesFor } from "./routes/shared.js";

const saved = process.env.SANDBOX_IDLE_MS;

afterEach(() => {
  if (saved === undefined) delete process.env.SANDBOX_IDLE_MS;
  else process.env.SANDBOX_IDLE_MS = saved;
});

describe("computerIdleMinutesFor", () => {
  it("reports the default ten-minute idle window for cloud computers", () => {
    delete process.env.SANDBOX_IDLE_MS;
    expect(computerIdleMinutesFor("docker")).toBe(10);
  });

  it("follows SANDBOX_IDLE_MS", () => {
    process.env.SANDBOX_IDLE_MS = String(30 * 60_000);
    expect(computerIdleMinutesFor("docker")).toBe(30);
  });

  it("is null when idle sleep is disabled", () => {
    process.env.SANDBOX_IDLE_MS = "0";
    expect(computerIdleMinutesFor("docker")).toBeNull();
  });

  it("is null when there is no cloud computer", () => {
    delete process.env.SANDBOX_IDLE_MS;
    expect(computerIdleMinutesFor("none")).toBeNull();
    expect(computerIdleMinutesFor("desktop")).toBeNull();
  });
});
