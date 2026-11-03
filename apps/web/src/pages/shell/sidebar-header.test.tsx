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

describe("SidebarHeader logo", () => {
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
          createMenuOpen={false}
          setCreateMenuOpen={vi.fn()}
          activityMode={false}
          toggleActivityMode={vi.fn()}
          searchOpen={false}
          onSearch={vi.fn()}
          setBotsSidebarCollapsedPref={collapse}
          bots={[]}
          setMobileSidebarOpen={vi.fn()}
          setPanel={vi.fn()}
          navigate={vi.fn()}
          setNewSpaceOpen={vi.fn()}
          setCreateBotOpen={vi.fn()}
        />,
      ),
    );
    return {
      host,
      collapse,
      done: () => act(async () => root.unmount()).then(() => host.remove()),
    };
  }
  const viewBox = (host: HTMLElement) =>
    host.querySelector('svg[aria-label="Althius"]')?.getAttribute("viewBox");

  it("opens with the symbol and the word, and the button folds the menu", async () => {
    const { host, collapse, done } = await show(false);
    expect(viewBox(host)).toMatch(/^0 0 25\.5 /);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-testid="minimize-bots-sidebar"]')?.click(),
    );
    expect(collapse).toHaveBeenCalledWith(true);
    await done();
  });

  it("folded, keeps only the symbol and the button unfolds the menu", async () => {
    const { host, collapse, done } = await show(true);
    expect(viewBox(host)).toMatch(/^0 0 6\.9 /);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-testid="restore-bots-sidebar"]')?.click(),
    );
    expect(collapse).toHaveBeenCalledWith(false);
    await done();
  });
});
