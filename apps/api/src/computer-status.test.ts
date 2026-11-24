import { describe, expect, it } from "vitest";
import { executionBlocksUserTakeover, toComputerStatus } from "./computer-status.js";

describe("toComputerStatus", () => {
  it("shows a quarantined computer as an error without making its screen available", () => {
    expect(
      toComputerStatus("bot", {
        kind: "novita",
        state: "quarantined",
        scope: "team",
        controlHolder: "none",
        homeRevision: "saved",
      }),
    ).toMatchObject({ state: "error", screenAvailable: false });
  });
  it("only marks control that is bound to a waiting run as a requested takeover", () => {
    const computer = {
      kind: "fake",
      state: "running",
      scope: "team",
      controlHolder: "user",
      controlBotId: "bot-1",
      controlRunId: "run-1",
      homeRevision: "revision-1",
    };

    expect(toComputerStatus("bot-1", computer).takeoverRequested).toBe(true);
    expect(toComputerStatus("bot-1", { ...computer, controlRunId: null }).takeoverRequested).toBe(
      false,
    );
  });

  it("passes through the busy bot name when takeover is blocked", () => {
    const computer = {
      kind: "fake",
      state: "running",
      scope: "team",
      controlHolder: "none",
      homeRevision: "revision-1",
    };
    expect(toComputerStatus("bot-1", computer).busyBotName).toBeNull();
    expect(toComputerStatus("bot-1", computer, "Writer").busyBotName).toBe("Writer");
  });

  it("hides update on desktop computers", () => {
    expect(
      toComputerStatus("bot-1", {
        kind: "desktop",
        state: "running",
        scope: "team",
        controlHolder: "none",
        homeRevision: "r1",
      }).canUpdate,
    ).toBe(false);
    expect(
      toComputerStatus("bot-1", {
        kind: "e2b",
        state: "running",
        scope: "team",
        controlHolder: "none",
        homeRevision: "r1",
      }).canUpdate,
    ).toBe(true);
  });

  it("exposes computerId, single_run_lease scope, executionState, and clear statusMessage for every state", () => {
    const busy = toComputerStatus(
      "bot-1",
      {
        id: "comp-1",
        kind: "docker",
        state: "running",
        scope: "dedicated",
        controlHolder: "bot",
        homeRevision: "r1",
      },
      "Importer",
    );
    expect(busy).toMatchObject({
      computerId: "comp-1",
      executionState: "busy",
      leaseScope: "single_run_lease",
    });
    expect(busy.statusMessage).toContain("Importer");

    const offline = toComputerStatus("bot-1", {
      id: "comp-2",
      kind: "docker",
      state: "stopped",
      scope: "dedicated",
      controlHolder: "none",
      homeRevision: "r1",
    });
    expect(offline).toMatchObject({
      computerId: "comp-2",
      executionState: "offline",
      leaseScope: "single_run_lease",
    });
    expect(offline.statusMessage).toContain("offline");

    const booting = toComputerStatus("bot-1", {
      id: "comp-3",
      kind: "docker",
      state: "booting",
      scope: "dedicated",
      controlHolder: "none",
      homeRevision: "r1",
    });
    expect(booting.executionState).toBe("booting");
    expect(booting.statusMessage).toContain("booting");

    const takeover = toComputerStatus("bot-1", {
      id: "comp-4",
      kind: "docker",
      state: "running",
      scope: "dedicated",
      controlHolder: "user",
      controlBotId: "bot-1",
      controlRunId: "run-1",
      homeRevision: "r1",
    });
    expect(takeover.executionState).toBe("takeover");
    expect(takeover.statusMessage).toContain("takeover");
  });
});

describe("executionBlocksUserTakeover", () => {
  const now = Date.parse("2026-08-25T12:00:00.000Z");

  it("allows takeover when there is no execution lease", () => {
    expect(
      executionBlocksUserTakeover({
        hasLease: false,
        leaseExpiresAt: new Date(now + 60_000),
        runStatus: "running",
        now,
      }),
    ).toBe(false);
  });

  it("allows takeover while the run is waiting for the user", () => {
    expect(
      executionBlocksUserTakeover({
        hasLease: true,
        leaseExpiresAt: new Date(now + 60_000),
        runStatus: "waiting_takeover",
        now,
      }),
    ).toBe(false);
  });

  it("allows takeover while the waiting run continues for a chat message", () => {
    expect(
      executionBlocksUserTakeover({
        hasLease: true,
        leaseExpiresAt: new Date(now + 60_000),
        runStatus: "running",
        now,
        takeoverRequested: true,
      }),
    ).toBe(false);
  });

  it("blocks takeover for an active lease or active run", () => {
    expect(
      executionBlocksUserTakeover({
        hasLease: true,
        leaseExpiresAt: new Date(now + 60_000),
        runStatus: "running",
        now,
      }),
    ).toBe(true);
    expect(
      executionBlocksUserTakeover({
        hasLease: true,
        leaseExpiresAt: new Date(now - 1),
        runStatus: "running",
        now,
      }),
    ).toBe(true);
    expect(
      executionBlocksUserTakeover({
        hasLease: true,
        leaseExpiresAt: new Date(now + 60_000),
        runStatus: "completed",
        now,
      }),
    ).toBe(true);
  });

  it("allows takeover when both the lease and run are inactive", () => {
    expect(
      executionBlocksUserTakeover({
        hasLease: true,
        leaseExpiresAt: new Date(now - 1),
        runStatus: "completed",
        now,
      }),
    ).toBe(false);
  });
});
