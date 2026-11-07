import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computerDiskLimitBytes,
  computerResourceLimits,
  computerResourceLimitsDrift,
  computerStorageOpt,
  computerStorageOptMatches,
  containerCreateOptions,
} from "./computer-spec.js";

const KEYS = [
  "ALTHIUS_COMPUTER_MEMORY",
  "ALTHIUS_COMPUTER_CPUS",
  "ALTHIUS_COMPUTER_PIDS_LIMIT",
  "ALTHIUS_COMPUTER_DISK",
] as const;
const saved = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const createInput = {
  name: "althius-bot-x",
  image: "althius/computer:local",
  botId: "bot-x",
  spaceId: "ws",
  homePath: "/var/althius/homes/bot-x",
};

describe("computer disk ceiling", () => {
  it("sets no disk quota by default, since most Docker hosts cannot enforce one", () => {
    expect(computerDiskLimitBytes()).toBe(0);
    expect(computerStorageOpt()).toEqual({});
    expect("StorageOpt" in containerCreateOptions(createInput).HostConfig).toBe(false);
  });

  it("treats blank and explicit opt-outs as no ceiling", () => {
    for (const value of ["", "  ", "0", "none", "unlimited"]) {
      expect(computerDiskLimitBytes(value)).toBe(0);
    }
  });

  it("passes the configured size to Docker in bytes", () => {
    process.env.ALTHIUS_COMPUTER_DISK = "20g";
    expect(containerCreateOptions(createInput).HostConfig).toMatchObject({
      StorageOpt: { size: String(20 * 1024 ** 3) },
    });
  });

  it("rejects malformed or tiny sizes so a typo fails at startup", () => {
    expect(() => computerDiskLimitBytes("20 gigs")).toThrow(/ALTHIUS_COMPUTER_DISK/);
    expect(() => computerDiskLimitBytes("512m")).toThrow(/at least 1g/);
  });

  it("matches a container created with the same ceiling, in any unit", () => {
    const bytes = 10 * 1024 ** 3;
    expect(computerStorageOptMatches({ size: String(bytes) }, bytes)).toBe(true);
    expect(computerStorageOptMatches({ size: "10g" }, bytes)).toBe(true);
    expect(computerStorageOptMatches({ size: "5g" }, bytes)).toBe(false);
    expect(computerStorageOptMatches(undefined, bytes)).toBe(false);
  });

  it("replaces a capped computer once the ceiling is removed", () => {
    expect(computerStorageOptMatches(undefined, 0)).toBe(true);
    expect(computerStorageOptMatches({}, 0)).toBe(true);
    expect(computerStorageOptMatches({ size: "10g" }, 0)).toBe(false);
  });
});

describe("computer resource drift", () => {
  it("leaves a computer that already has the configured ceilings alone", () => {
    const desired = computerResourceLimits();
    expect(computerResourceLimitsDrift({ ...desired }, desired)).toBeNull();
  });

  it("returns the new ceilings when an operator lowers memory or CPUs", () => {
    process.env.ALTHIUS_COMPUTER_MEMORY = "1g";
    process.env.ALTHIUS_COMPUTER_CPUS = "1";
    const current = {
      Memory: 2 * 1024 ** 3,
      MemorySwap: 2 * 1024 ** 3,
      NanoCpus: 2e9,
      PidsLimit: 2048,
    };
    expect(computerResourceLimitsDrift(current)).toEqual({
      Memory: 1024 ** 3,
      MemorySwap: 1024 ** 3,
      NanoCpus: 1e9,
      PidsLimit: 2048,
    });
  });

  it("reads Docker's unlimited markers as no ceiling", () => {
    const unlimited = { Memory: 0, MemorySwap: 0, NanoCpus: 0, PidsLimit: 0 };
    expect(
      computerResourceLimitsDrift(
        { Memory: 0, MemorySwap: -1, NanoCpus: 0, PidsLimit: null },
        unlimited,
      ),
    ).toBeNull();
  });

  it("caps a computer created before ceilings existed", () => {
    expect(
      computerResourceLimitsDrift({ Memory: 0, MemorySwap: 0, NanoCpus: 0, PidsLimit: 0 }),
    ).toEqual(computerResourceLimits());
  });
});
