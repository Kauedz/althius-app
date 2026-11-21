// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarHeader, useCreateMenu } from "./sidebar-header";

// The header's copy is not under test.
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function Probe() {
  const [open, setOpen] = useCreateMenu();
  return (
    <button type="button" onClick={() => setOpen(false)}>
      {open ? "open" : "closed"}
    </button>
  );
}

it("keeps Cmd/Ctrl-N pressed before the sidebar shows, so the menu opens with it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Probe />));
    expect(host.textContent).toBe("closed");
    const press = new KeyboardEvent("keydown", { key: "n", ctrlKey: true, cancelable: true });
    await act(async () => window.dispatchEvent(press));
    expect(press.defaultPrevented).toBe(true);
    expect(host.textContent).toBe("open");
    await act(async () => host.querySelector("button")!.click());
    await act(async () =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "n", ctrlKey: true, shiftKey: true }),
      ),
    );
    expect(host.textContent).toBe("closed");
  } finally {
    await act(async () => root.unmount());
  }
});

describe("SidebarHeader controls", () => {
  async function show(mini: boolean) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const collapse = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <SidebarHeader
          mini={mini}
          activityMode={false}
          toggleActivityMode={vi.fn()}
          searchOpen={false}
          onSearch={vi.fn()}
          setBotsSidebarCollapsedPref={collapse}
        />,
      ),
    );
    return {
      host,
      collapse,
      done: () => act(async () => root.unmount()).then(() => host.remove()),
    };
  }

  it("renders search, activity, and minimize when expanded", async () => {
    const { host, collapse, done } = await show(false);
    expect(host.querySelector('[data-testid="sidebar-search-trigger"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Activity"]')).not.toBeNull();
    await act(async () =>
      host.querySelector<HTMLElement>('[data-testid="minimize-bots-sidebar"]')?.click(),
    );
    expect(collapse).toHaveBeenCalledWith(true);
    await done();
  });

  it("shows restore trigger when mini", async () => {
    const { host, collapse, done } = await show(true);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-testid="restore-bots-sidebar"]')?.click(),
    );
    expect(collapse).toHaveBeenCalledWith(false);
    await done();
  });
});
