import { describe, expect, it } from "vitest";
import { hiddenSignalTypes, isHiddenSignal, visibleSignalTypes } from "./visible-signals";

describe("the signals shown on the screens", () => {
  it("leave out the hidden-customer test and the Instagram engagement, and keep the rest", () => {
    const ids = visibleSignalTypes().map((type) => type.id);
    expect(ids).not.toContain("lead-oculto");
    expect(ids).not.toContain("engajou-instagram");
    expect(ids).toContain("vagas");
  });

  it("name the signals set aside, so their runs stay out of the lists too", () => {
    expect(
      hiddenSignalTypes()
        .map((type) => type.id)
        .sort(),
    ).toEqual(["engajou-instagram", "lead-oculto"]);
    expect(isHiddenSignal({ id: "vagas" })).toBe(false);
  });
});
