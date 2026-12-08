import { describe, expect, it } from "vitest";
import { buttonVariants } from "./components/ui/button.js";
import { cn } from "./lib/utils.js";

describe("buttonVariants", () => {
  it.each(["default", "sm", "xs", "icon-sm", "icon-lg"] as const)(
    // Manual v2.0, cap. 11: buttons are square. This used to assert the pill; the square is the
    // decided behavior, not a loosened test.
    "keeps floating buttons square at size %s",
    (size) => {
      // Button merges its classes with cn, so later radius classes win.
      const classes = cn(buttonVariants({ variant: "floating", size })).split(" ");
      expect(classes).toContain("rounded-none");
      expect(classes.filter((name) => /^rounded-(?!none$)/.test(name))).toEqual([]);
    },
  );
});
