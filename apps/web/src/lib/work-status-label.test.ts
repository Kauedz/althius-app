import { WORK_STATUS_FORBIDDEN, WORK_STATUS_LINE, WORK_STATUSES } from "@althius/core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/core/macro", () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
}));

import { workStatusLabel } from "./work-status-label";

describe("work status labels", () => {
  it("shows exactly the line the server sends for each status", () => {
    for (const status of WORK_STATUSES)
      expect(workStatusLabel(status)).toBe(WORK_STATUS_LINE[status]);
  });

  it("never shows a provider, a tool, a model or how the work is done", () => {
    for (const status of WORK_STATUSES) {
      expect(workStatusLabel(status), status).not.toMatch(WORK_STATUS_FORBIDDEN);
    }
  });
});
