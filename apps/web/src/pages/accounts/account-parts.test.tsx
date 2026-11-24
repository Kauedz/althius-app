// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { LinkFaviconsContext } from "@althius/chat-ui/web";
import {
  CommitteeStack,
  CompanyMark,
  FitLabel,
  HeatBadge,
  HeatReasons,
  SignalBadge,
  useStageLabel,
} from "./account-parts";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const show = (node: ReactNode) => act(async () => root.render(node));

// The icon answers are cached per endpoint and origin for the session, so each test asks its own endpoint.
function withIcons(
  endpoint: string,
  load: (origin: string) => Promise<{ icon: string | null }>,
  node: ReactNode,
) {
  return (
    <LinkFaviconsContext.Provider value={{ endpoint, load }}>{node}</LinkFaviconsContext.Provider>
  );
}

describe("CompanyMark", () => {
  it("shows the initials when the company has no site", async () => {
    const load = vi.fn(async () => ({ icon: "data:image/png;base64,AAAA" }));
    await show(withIcons("mark-no-site", load, <CompanyMark name="Acme Cargas" />));
    expect(container.textContent).toBe("AC");
    expect(container.querySelector("img")).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("shows the site's icon once the API has one, asked by the site's origin", async () => {
    const load = vi.fn(async () => ({ icon: "data:image/png;base64,AAAA" }));
    await show(
      withIcons("mark-icon", load, <CompanyMark name="Acme Cargas" domain="acme.example" />),
    );
    expect(load).toHaveBeenCalledWith("https://acme.example");
    expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(container.textContent).toBe("");
  });

  it("keeps the initials when the site has no icon", async () => {
    const load = vi.fn(async () => ({ icon: null }));
    await show(
      withIcons("mark-none", load, <CompanyMark name="Acme Cargas" domain="acme.example" />),
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("AC");
  });

  it("goes back to the initials when the image does not load", async () => {
    const load = vi.fn(async () => ({ icon: "data:image/png;base64,BROKEN" }));
    await show(
      withIcons("mark-broken", load, <CompanyMark name="Acme Cargas" domain="acme.example" />),
    );
    const image = container.querySelector("img");
    expect(image).not.toBeNull();
    await act(async () => image?.dispatchEvent(new Event("error")));
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("AC");
  });
});

describe("SignalBadge", () => {
  it("shows nothing for zero hot signals", async () => {
    await show(<SignalBadge count={0} />);
    expect(container.innerHTML).toBe("");
  });

  it("names the signal count for screen readers", async () => {
    await show(<SignalBadge count={3} />);
    const badge = container.querySelector('[role="img"]');
    expect(badge?.getAttribute("aria-label")).toBe("Hot, 3 signals");
    expect(container.textContent).toBe("3");
    await show(<SignalBadge count={1} />);
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "Hot, 1 signal",
    );
  });
});

describe("FitLabel", () => {
  it("names fit and not-fit in words", async () => {
    await show(<FitLabel fit="fit" />);
    expect(container.textContent).toBe("Fit");
    await show(<FitLabel fit="not_fit" />);
    expect(container.textContent).toBe("Not a fit");
  });

  it("shows a dash for an account never evaluated", async () => {
    await show(<FitLabel fit={null} />);
    expect(container.textContent).toBe("—");
    expect(container.querySelector("[aria-label]")?.getAttribute("aria-label")).toBe(
      "Fit not evaluated",
    );
  });
});

describe("CommitteeStack", () => {
  it("shows three avatars and the rest as +N", async () => {
    await show(<CommitteeStack names={["Ana Lima", "Bruno Reis", "Carla Dias"]} total={5} />);
    expect(container.querySelectorAll('[role="img"]')).toHaveLength(3);
    expect(container.textContent).toContain("AL");
    expect(container.textContent).toContain("+2");
    expect(container.querySelector('[aria-label="Ana Lima"]')).not.toBeNull();
  });

  it("shows a dash when the committee is empty", async () => {
    await show(<CommitteeStack names={[]} total={0} />);
    expect(container.textContent).toBe("—");
  });

  it("renders photos for members that have one and initials for those without", async () => {
    await show(
      <CommitteeStack
        names={[
          { name: "Ana Lima", photo: "data:image/png;base64,AA==" },
          { name: "Bruno Reis", photo: null },
        ]}
        total={2}
      />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe("data:image/png;base64,AA==");
    expect(container.textContent).toContain("BR");
  });
});

describe("useStageLabel", () => {
  it("names every stage", async () => {
    let labels: string[] = [];
    function Probe() {
      const label = useStageLabel();
      labels = [
        "discovery",
        "hot",
        "fit",
        "reaching_out",
        "replied",
        "meeting",
        "no_show",
        "in_crm",
        "discarded",
      ].map((stage) => label(stage as never));
      return null;
    }
    await show(<Probe />);
    expect(labels).toEqual([
      "New",
      "Hot",
      "Fit",
      "Reaching out",
      "Replied",
      "Meeting",
      "NoShow",
      "In CRM",
      "Discarded",
    ]);
  });
});

describe("HeatReasons", () => {
  it("says the reasons in the open, as text, without the score", async () => {
    await show(<HeatReasons fit="fit" hotSignals={2} />);
    expect(container.querySelector('[data-testid="heat-reasons"]')?.textContent).toBe(
      "Has: 2 signals in the last 30 days; Fit confirmed. Missing: fewer than 3 signals.",
    );
  });

  it("says nothing while there is nothing to judge", async () => {
    await show(<HeatReasons fit={null} hotSignals={0} />);
    expect(container.querySelector('[data-testid="heat-reasons"]')).toBeNull();
  });
});

describe("HeatBadge", () => {
  it("shows a score from 1 to 3 and says why, in words that never call it hot or cold", async () => {
    await show(<HeatBadge fit="fit" hotSignals={3} />);
    const badge = container.querySelector('[role="img"]');
    expect(badge?.textContent).toBe("3/3");
    // One line for the signals: the count and what three or more is worth, not the count twice.
    expect(badge?.getAttribute("aria-label")).toBe(
      "Heat 3 of 3. Has: 3 signals in the last 30 days (3+ is worth 2 points); Fit confirmed.",
    );
  });

  it("names what is missing", async () => {
    await show(<HeatBadge fit="fit" hotSignals={1} />);
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "Heat 2 of 3. Has: 1 signal in the last 30 days; Fit confirmed. Missing: fewer than 3 signals.",
    );
  });

  it("opens with why the score is capped for an account outside the profile", async () => {
    await show(<HeatBadge fit="not_fit" hotSignals={1} />);
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "Heat 1 of 3. Out of profile: heat capped at 1. Has: 1 signal in the last 30 days. Missing: fewer than 3 signals.",
    );
  });

  it("says the fit is not confirmed, with the same word, when it is unknown", async () => {
    await show(<HeatBadge fit={null} hotSignals={1} />);
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain(
      "Fit not confirmed",
    );
  });

  it("can be reached with the keyboard, so its reasons are not for the mouse alone", async () => {
    await show(<HeatBadge fit="fit" hotSignals={1} />);
    expect(container.querySelector('[role="img"]')?.getAttribute("tabindex")).toBe("0");
  });

  it("is in the accent color for a strong heat and muted for a weak one", async () => {
    const tokens = () => (container.querySelector('[role="img"]')?.className ?? "").split(/\s+/);

    await show(<HeatBadge fit="fit" hotSignals={3} />);
    expect(tokens()).toContain("text-primary");
    expect(tokens()).not.toContain("text-muted-foreground");

    await show(<HeatBadge fit="not_fit" hotSignals={5} />);
    expect(tokens()).toContain("text-muted-foreground");
    expect(tokens()).not.toContain("text-primary");

    await show(<HeatBadge fit={null} hotSignals={1} />);
    expect(tokens()).toContain("text-muted-foreground");
    expect(tokens()).not.toContain("text-primary");
  });

  it("shows a dash that says there is no score yet, when asked to, instead of nothing", async () => {
    await show(<HeatBadge fit={null} hotSignals={0} showEmpty />);
    const dash = container.querySelector('[role="img"]');
    expect(dash?.getAttribute("aria-label")).toBe("No score yet");
    expect(dash?.textContent).toBe("—");
  });

  it("shows nothing while there is nothing to judge", async () => {
    await show(<HeatBadge fit={null} hotSignals={0} />);
    expect(container.querySelector('[role="img"]')).toBeNull();
  });
});
