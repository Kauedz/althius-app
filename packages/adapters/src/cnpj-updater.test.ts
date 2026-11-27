import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  last: null as {
    id: string;
    month: string;
    states: string[];
    rows: number;
    finishedAt?: Date;
  } | null,
  running: false,
  refreshMapCounts: vi.fn<(...args: unknown[]) => Promise<number>>(async () => 820_000),
  refreshCnaeCounts: vi.fn<(...args: unknown[]) => Promise<{ states: number; rows: number }>>(
    async () => ({ states: 27, rows: 1_500_000 }),
  ),
  pruneGeocodes: vi.fn<(...args: unknown[]) => Promise<number>>(async () => 42),
}));
const imported = vi.hoisted(() => ({
  latestMonth: vi.fn(async () => "2026-11"),
  importCnpjBase: vi.fn(),
  monthLastModified: vi.fn<() => Promise<Date | undefined>>(async () => undefined),
}));

vi.mock("@althius/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@althius/db")>()),
  latestFinishedCnpjImport: vi.fn(async () => db.last),
  cnpjImportRunning: vi.fn(async () => db.running),
  startCnpjImport: vi.fn(async () => "import-2"),
  finishCnpjImport: vi.fn(),
  sweepCnpjBase: vi.fn(),
  updateCnpjSimples: vi.fn(),
  upsertCnpjCities: vi.fn(),
  upsertCnpjCompanies: vi.fn(),
  upsertCnpjEstablishments: vi.fn(),
  refreshCnpjMapCounts: (...args: unknown[]) => db.refreshMapCounts(...args),
  refreshCnpjMapCnaeCounts: (...args: unknown[]) => db.refreshCnaeCounts(...args),
  pruneStaleCnpjGeocodes: (...args: unknown[]) => db.pruneGeocodes(...args),
}));
vi.mock("./cnpj-import.js", () => imported);

const { createCnpjBaseUpdater } = await import("./cnpj-updater.js");

const HOUR = 60 * 60 * 1000;
const prisma = {} as never;

/** An import that starts at once (its row is on record) and ends when the test lets it. */
function slowImport() {
  let end!: () => void;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  imported.importCnpjBase.mockImplementation(async (options) => {
    await options.writes.start("2026-11", options.states);
    await done;
    return { month: "2026-11", establishments: 5 };
  });
  return end;
}

beforeEach(() => {
  db.last = { id: "import-1", month: "2026-10", states: [], rows: 100 };
  db.running = false;
  db.refreshMapCounts.mockClear().mockResolvedValue(820_000);
  db.refreshCnaeCounts.mockClear().mockResolvedValue({ states: 27, rows: 1_500_000 });
  db.pruneGeocodes.mockClear().mockResolvedValue(42);
  imported.latestMonth.mockClear().mockResolvedValue("2026-11");
  imported.importCnpjBase.mockReset();
  imported.monthLastModified.mockClear().mockResolvedValue(undefined);
});

describe("keeping the CNPJ base up to date", () => {
  it("leaves a base that was never imported alone: the first import is made by hand", async () => {
    db.last = null;
    await createCnpjBaseUpdater({ prisma })();
    expect(imported.latestMonth).not.toHaveBeenCalled();
    expect(imported.importCnpjBase).not.toHaveBeenCalled();
  });

  it("does nothing while the last import already holds the newest month", async () => {
    imported.latestMonth.mockResolvedValue("2026-10");
    await createCnpjBaseUpdater({ prisma })();
    expect(imported.importCnpjBase).not.toHaveBeenCalled();
  });

  it("does nothing while another import is still reading", async () => {
    db.running = true;
    await createCnpjBaseUpdater({ prisma })();
    expect(imported.latestMonth).not.toHaveBeenCalled();
    expect(imported.importCnpjBase).not.toHaveBeenCalled();
  });

  it("imports a newer month for the states of the last import, answering once the import is on record", async () => {
    db.last = { id: "import-1", month: "2026-10", states: ["RS", "SP"], rows: 100 };
    const end = slowImport();
    await createCnpjBaseUpdater({ prisma })();
    expect(imported.importCnpjBase).toHaveBeenCalledWith(
      expect.objectContaining({ month: "2026-11", states: ["RS", "SP"] }),
    );
    // The pass came back although the import is still reading; letting it end does not start another.
    end();
  });

  it("asks the listing only every few hours, and never starts a second import while one reads", async () => {
    let now = 1_000_000;
    const end = slowImport();
    const update = createCnpjBaseUpdater({ prisma, now: () => now });
    await update();
    now += 7 * HOUR;
    await update();
    expect(imported.importCnpjBase).toHaveBeenCalledTimes(1);
    end();
  });

  it("tries again after the interval when the import fails, and says so", async () => {
    let now = 1_000_000;
    imported.importCnpjBase.mockRejectedValue(new Error("The Federal Revenue answered 503"));
    const update = createCnpjBaseUpdater({ prisma, now: () => now });
    await update();
    await update();
    expect(imported.importCnpjBase).toHaveBeenCalledTimes(1);
    now += 7 * HOUR;
    await update();
    expect(imported.importCnpjBase).toHaveBeenCalledTimes(2);
  });

  it("imports the same month again when the official files were republished after the last import", async () => {
    db.last = {
      id: "import-1",
      month: "2026-11",
      states: ["SP"],
      rows: 100,
      finishedAt: new Date("2026-11-18T15:00:00Z"),
    };
    imported.latestMonth.mockResolvedValue("2026-11");
    imported.monthLastModified.mockResolvedValue(new Date("2026-11-25T09:00:00Z"));
    imported.importCnpjBase.mockResolvedValue({ month: "2026-11", establishments: 5 });
    await createCnpjBaseUpdater({ prisma })({ force: true });
    expect(imported.importCnpjBase).toHaveBeenCalledWith(
      expect.objectContaining({ month: "2026-11", states: ["SP"] }),
    );
  });

  it("force bypasses the few-hours interval so the systemd timer can check daily", async () => {
    let now = 1_000_000;
    imported.latestMonth.mockResolvedValue("2026-10");
    const update = createCnpjBaseUpdater({ prisma, now: () => now });
    await update();
    expect(imported.latestMonth).toHaveBeenCalledTimes(1);
    now += 60_000;
    await update({ force: true });
    expect(imported.latestMonth).toHaveBeenCalledTimes(2);
  });

  it("rebuilds default and per-CNAE map counts and prunes stale geocodes after a monthly import finishes", async () => {
    db.last = { id: "import-1", month: "2026-10", states: ["RS", "SP"], rows: 100 };
    imported.importCnpjBase.mockResolvedValue({ month: "2026-11", establishments: 5 });
    await createCnpjBaseUpdater({ prisma })();
    await vi.waitFor(() => {
      expect(db.refreshMapCounts).toHaveBeenCalledWith(prisma);
      expect(db.refreshCnaeCounts).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ states: ["RS", "SP"] }),
      );
      expect(db.pruneGeocodes).toHaveBeenCalledWith(prisma);
    });
  });

  it("still rebuilds CNAE map counts and prunes geocodes if the default map-count refresh fails", async () => {
    db.last = { id: "import-1", month: "2026-10", states: [], rows: 100 };
    db.refreshMapCounts.mockRejectedValueOnce(new Error("transient db error"));
    imported.importCnpjBase.mockResolvedValue({ month: "2026-11", establishments: 5 });
    await createCnpjBaseUpdater({ prisma })();
    await vi.waitFor(() => {
      expect(db.refreshMapCounts).toHaveBeenCalledTimes(1);
      expect(db.refreshCnaeCounts).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ states: undefined }),
      );
      expect(db.pruneGeocodes).toHaveBeenCalledWith(prisma);
    });
  });
});
