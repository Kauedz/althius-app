import { describe, expect, it } from "vitest";
import { creditsAlertDismissed, creditsAlertLevel } from "./sidebar-credits";

const credits = (total: number, monthlyAllowance = 100) => ({
  monthlyAllowance,
  monthlyRemaining: total,
  topup: 0,
  total,
  resetsAt: "2027-01-01T03:00:00.000Z",
});

describe("credits alert card (OpenBot storage card levels)", () => {
  it("stays hidden with plenty left, warns at a tenth, and turns critical at zero", () => {
    expect(creditsAlertLevel(credits(50))).toBeNull();
    expect(creditsAlertLevel(credits(10))).toBe("low");
    expect(creditsAlertLevel(credits(0))).toBe("full");
  });

  it("never warns without a monthly allowance or before credits load", () => {
    expect(creditsAlertLevel(credits(0, 0))).toBeNull();
    expect(creditsAlertLevel(null)).toBeNull();
  });

  it("remembers a dismissal only until the credits renew", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    } as unknown as Storage;
    expect(creditsAlertDismissed(credits(5), storage)).toBe(false);
    store.set("althius.sidebar.creditsAlertDismissed", "2027-01-01T03:00:00.000Z");
    expect(creditsAlertDismissed(credits(5), storage)).toBe(true);
    expect(
      creditsAlertDismissed({ ...credits(5), resetsAt: "2027-02-01T03:00:00.000Z" }, storage),
    ).toBe(false);
  });
});
