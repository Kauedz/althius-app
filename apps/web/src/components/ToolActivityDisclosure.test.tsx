// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: unknown }) => children,
}));

vi.mock("@lingui/core/macro", () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
}));

import {
  StandaloneToolActivity,
  ToolActivityDisclosure,
  ToolOnlyNarration,
  toolStepLabel,
} from "./ToolActivityDisclosure";

/** The words a reader sees, with each element's text as its own word. */
const visibleText = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("ToolActivityDisclosure", () => {
  it("says only that the bot is working while a run is live", () => {
    const html = renderToStaticMarkup(<ToolActivityDisclosure live />);
    expect(visibleText(html)).toBe("Working…");
    expect(html).toContain('data-testid="tool-activity"');
  });

  it("shows nothing once the run is done", () => {
    expect(renderToStaticMarkup(<ToolActivityDisclosure live={false} />)).toBe("");
  });

  it("shows a closed list of the kinds of work once the reply is done, and nothing else of the run", () => {
    const html = renderToStaticMarkup(
      <ToolActivityDisclosure
        live={false}
        steps={[
          { label: "web_search" },
          { label: "discovery_search" },
          { label: "discovery_search" },
          { label: "COMPOSIO_SEARCH_TOOLS" },
          { label: "committee_find" },
        ]}
      />,
    );
    expect(html).toContain('data-testid="work-trail"');
    expect(html).not.toContain("<details open");
    expect(visibleText(html)).toBe(
      "How I got here Researched online Searched for companies Built the buying committee",
    );
    expect(visibleText(html)).not.toMatch(
      /composio|search_tools|discovery_search|committee_find|×|\d/i,
    );
  });

  it("has no list when the run did nothing worth naming", () => {
    const html = renderToStaticMarkup(
      <ToolActivityDisclosure live={false} steps={[{ label: "ask_user" }]} />,
    );
    expect(html).toBe("");
  });

  it("has no control that could open the live steps, and no tool counts or names", () => {
    const html = renderToStaticMarkup(<ToolActivityDisclosure live />);
    expect(html).not.toContain("aria-expanded");
    expect(html).not.toContain("<button");
    expect(visibleText(html)).not.toMatch(/tool|composio|×/i);
  });
});

describe("the working line names the work, never the tool", () => {
  it.each([
    ["Web search", "Researching…", "research"],
    ["Discovery search", "Finding companies…", "discovery"],
    ["Committee find", "Building the buying committee…", "committee"],
    ["Linkedin jobs", "Analyzing job posts…", "jobs"],
    ["Meta ad library", "Checking ads…", "ads"],
    ["Enrich", "Enriching contacts…", "contacts"],
    ["Signal collect", "Collecting signals…", "signals"],
    ["Reclame aqui reviews", "Reading reviews…", "reviews"],
    ["Probe send", "Preparing the message…", "message"],
    ["Update bot", "Working…", "working"],
  ])("%s reads %s", (label, line, kind) => {
    const html = renderToStaticMarkup(
      <ToolActivityDisclosure live steps={[{ label: "Read file" }, { label }]} />,
    );
    expect(visibleText(html)).toBe(line);
    expect(html).toContain(`data-step="${kind}"`);
    expect(html).not.toContain(`>${label}<`);
  });

  it("announces itself politely to screen readers and keeps moving", () => {
    const html = renderToStaticMarkup(<ToolActivityDisclosure live />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("motion-safe:animate-pulse");
  });
});

describe("StandaloneToolActivity", () => {
  it("is a plain line while live, not a chat bubble, and nothing once done", () => {
    const live = renderToStaticMarkup(<StandaloneToolActivity live />);
    expect(visibleText(live)).toBe("Working…");
    expect(live).toContain('data-testid="tool-activity-line"');
    expect(live).not.toContain("rounded");
    expect(renderToStaticMarkup(<StandaloneToolActivity live={false} />)).toBe("");
  });
});

describe("ToolOnlyNarration", () => {
  const blocks = [
    { kind: "steps", steps: [{ label: "COMPOSIO_SEARCH_TOOLS", count: 2 }] },
    { kind: "text", text: "ignored" },
  ] as never;

  it("renders one slim line for a live tools-only message, without the tool names", () => {
    const html = renderToStaticMarkup(<ToolOnlyNarration blocks={blocks} live />);
    expect(visibleText(html)).toBe("Researching…");
    expect(html).not.toContain("COMPOSIO");
  });

  it("renders nothing once the run is done", () => {
    expect(renderToStaticMarkup(<ToolOnlyNarration blocks={blocks} live={false} />)).toBe("");
  });
});

describe("toolStepLabel", () => {
  it("returns the exact friendly strings for each step kind", () => {
    expect(toolStepLabel("company")).toBe("Looking up company data…");
    expect(toolStepLabel("jobs")).toBe("Analyzing job posts…");
    expect(toolStepLabel("ads")).toBe("Checking ads…");
    expect(toolStepLabel("reviews")).toBe("Reading reviews…");
    expect(toolStepLabel("contacts")).toBe("Enriching contacts…");
    expect(toolStepLabel("signals")).toBe("Collecting signals…");
    expect(toolStepLabel("message")).toBe("Preparing the message…");
    expect(toolStepLabel("memory")).toBe("Recalling the conversation…");
    expect(toolStepLabel("chart")).toBe("Building the chart…");
    expect(toolStepLabel("files")).toBe("Organizing the data…");
    expect(toolStepLabel("working")).toBe("Working…");
  });
});
