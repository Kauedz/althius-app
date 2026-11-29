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
  SignalBadge,
  SignalScoreGauge,
  SignalScoreReasons,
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

describe("SignalScoreGauge", () => {
  it("shows the score out of 100 and says what makes it", async () => {
    await show(<SignalScoreGauge score={66} detail={{ fresh: 2, older: 1 }} />);
    const gauge = container.querySelector('[data-testid="signal-score"]');
    expect(gauge?.textContent).toBe("66");
    expect(gauge?.getAttribute("aria-label")).toBe(
      "Signal score 66 of 100. 2 signals in the last 15 days; 1 older signal, counting less.",
    );
  });

  it("is only the number and its title when the signals are not known", async () => {
    await show(<SignalScoreGauge score={30} />);
    expect(
      container.querySelector('[data-testid="signal-score"]')?.getAttribute("aria-label"),
    ).toBe("Signal score 30 of 100");
  });

  it("says there are no recent signals at a score of zero, and draws no filled arc", async () => {
    await show(<SignalScoreGauge score={0} detail={{ fresh: 0, older: 0 }} />);
    const gauge = container.querySelector('[data-testid="signal-score"]');
    expect(gauge?.getAttribute("aria-label")).toContain("No recent signals.");
    expect(gauge?.querySelectorAll("path")).toHaveLength(1);
  });

  it("names itself on the large size and can be reached with the keyboard", async () => {
    await show(<SignalScoreGauge score={80} size="lg" />);
    const gauge = container.querySelector('[data-testid="signal-score"]');
    expect(gauge?.textContent).toContain("Signal score");
    expect(gauge?.getAttribute("tabindex")).toBe("0");
  });
});

describe("SignalScoreReasons", () => {
  it("says the reasons in the open, as text, without the score", async () => {
    await show(<SignalScoreReasons score={51} detail={{ fresh: 1, older: 1 }} />);
    expect(container.querySelector('[data-testid="signal-score-reasons"]')?.textContent).toBe(
      "1 signal in the last 15 days; 1 older signal, counting less.",
    );
  });
});
