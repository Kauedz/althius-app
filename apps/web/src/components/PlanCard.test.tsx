// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

import { PlanCard } from "./PlanCard";

describe("PlanCard", () => {
  it("lists each step with where it stands", () => {
    const html = renderToStaticMarkup(
      <PlanCard
        items={[
          { text: "Ler o site", status: "done" },
          { text: "Buscar empresas", status: "doing" },
          { text: "Montar a lista", status: "todo" },
        ]}
      />,
    );
    expect(html).toContain("Ler o site");
    expect(html).toContain('data-status="done"');
    expect(html).toContain('data-status="doing"');
    expect(html).toContain('aria-label="Done"');
    expect(html).toContain('aria-label="In progress"');
    expect(html).toContain('aria-label="To do"');
  });

  it("keeps two steps with the same words apart and shows nothing for an empty plan", () => {
    const twice = renderToStaticMarkup(
      <PlanCard
        items={[
          { text: "Revisar", status: "done" },
          { text: "Revisar", status: "todo" },
        ]}
      />,
    );
    expect(twice.match(/<li/g)).toHaveLength(2);
    expect(renderToStaticMarkup(<PlanCard items={[]} />)).toBe("");
  });
});
