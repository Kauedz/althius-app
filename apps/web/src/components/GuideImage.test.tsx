// @vitest-environment jsdom

import { ONBOARDING_GUIDE_IMAGE_STEPS } from "@althius/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const locale = vi.hoisted(() => ({ value: "pt-BR" }));
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));
vi.mock("../lib/i18n", () => ({ getActiveUiLocale: () => locale.value }));

import { GuideImage } from "./GuideImage";

describe("GuideImage", () => {
  it("shows the app's own picture of a step, in Portuguese or English", () => {
    expect(renderToStaticMarkup(<GuideImage step="accounts" />)).toContain(
      'src="/onboarding/accounts.pt-BR.jpg"',
    );
    locale.value = "de";
    expect(renderToStaticMarkup(<GuideImage step="accounts" />)).toContain(
      'src="/onboarding/accounts.en.jpg"',
    );
  });

  it("shows nothing for a step it has no picture of, so a bot cannot point it elsewhere", () => {
    expect(renderToStaticMarkup(<GuideImage step="../../secret" />)).toBe("");
    expect(renderToStaticMarkup(<GuideImage step="welcome" />)).toBe("");
  });

  it("has a picture file for every step that names one, in both languages", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    // Tests run from the repository root.
    const folder = join(process.cwd(), "apps/web/public/onboarding");
    for (const step of ONBOARDING_GUIDE_IMAGE_STEPS) {
      for (const language of ["pt-BR", "en"]) {
        expect(existsSync(join(folder, `${step}.${language}.jpg`)), `${step}.${language}`).toBe(
          true,
        );
      }
    }
  });
});
