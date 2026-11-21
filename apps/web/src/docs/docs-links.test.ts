import { describe, expect, it } from "vitest";
import { docsLinks } from "./docs-links";

describe("docs links", () => {
  it("moves the guide's own links under the app's help page", () => {
    const links = docsLinks("/app/ajuda");
    expect(links.page("prospeccao", "comite")).toBe("/app/ajuda/prospeccao/comite");
    expect(links.local("/docs/prospeccao/comite#fontes")).toBe(
      "/app/ajuda/prospeccao/comite#fontes",
    );
    expect(links.local("/docs")).toBe("/app/ajuda");
  });

  it("leaves other links alone", () => {
    const links = docsLinks("/app/ajuda");
    expect(links.local("/docsx/page")).toBeUndefined();
    expect(links.local("https://example.test/docs/a")).toBeUndefined();
    expect(links.local("/app/contas")).toBeUndefined();
  });

  it("keeps the public guide where it was", () => {
    expect(docsLinks("/docs").local("/docs/ajuda/faq")).toBe("/docs/ajuda/faq");
  });
});
