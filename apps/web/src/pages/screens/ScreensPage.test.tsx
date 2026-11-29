// @vitest-environment jsdom
import type { ScreensFramesOutput } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom has no matchMedia; the avatar's motion hook reads the reduced-motion preference.
vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
}));

const navigate = vi.fn();
const framesRpc = vi.fn<(input?: unknown) => Promise<ScreensFramesOutput>>();

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
}));

vi.mock("../../lib/rpc", () => ({
  rpc: {
    screens: {
      frames: (...args: unknown[]) => framesRpc(...(args as [])),
    },
  },
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, part, idx) => acc + part + (values[idx] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { ScreensPage } from "./ScreensPage";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderPage() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<ScreensPage />);
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("ScreensPage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    navigate.mockReset();
    framesRpc.mockReset();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    container?.remove();
    root = null;
    container = null;
    vi.useRealTimers();
  });

  it("renders working frame, withholds held takeover screen, and shows stopped state", async () => {
    framesRpc.mockResolvedValue({
      pollAfterMs: 4_000,
      frames: [
        {
          botId: "bot-1",
          botName: "Researcher",
          botColor: "#111111",
          avatarSet: null,
          workStatus: "working",
          computerId: "c-1",
          computerStatus: "working",
          heldForTakeover: false,
          frameDataUrl: "data:image/png;base64,QUFB",
          frameHash: "h1",
          unchanged: false,
          capturedAt: "2026-05-01T10:00:00.000Z",
          fromTurn: false,
          stale: false,
        },
        {
          botId: "bot-2",
          botName: "Takeover",
          botColor: "#111111",
          avatarSet: null,
          workStatus: "working",
          computerId: "c-2",
          computerStatus: "working",
          heldForTakeover: true,
          frameDataUrl: null,
          frameHash: null,
          unchanged: false,
          capturedAt: null,
          fromTurn: false,
          stale: false,
        },
        {
          botId: "bot-3",
          botName: "Sleeper",
          botColor: "#111111",
          avatarSet: null,
          workStatus: "idle",
          computerId: "c-3",
          computerStatus: "asleep",
          heldForTakeover: false,
          frameDataUrl: null,
          frameHash: null,
          unchanged: false,
          capturedAt: null,
          fromTurn: false,
          stale: false,
        },
      ],
    });

    await renderPage();

    const img = container!.querySelector<HTMLImageElement>("img");
    expect(img?.src).toBe("data:image/png;base64,QUFB");
    expect(container!.textContent).toContain("In control");
    expect(container!.textContent).toContain("Hidden during control");
    expect(container!.textContent).toContain("Stopped");
    expect(container!.querySelectorAll("img").length).toBe(1);

    // Pausing stops further polling
    const pauseBtn = container!.querySelector<HTMLButtonElement>(
      '[data-testid="screens-toggle-live"]',
    )!;
    const callsBeforePause = framesRpc.mock.calls.length;
    await act(async () => {
      pauseBtn.click();
    });
    await act(async () => {
      vi.advanceTimersByTime(15_000);
      await Promise.resolve();
    });
    expect(framesRpc).toHaveBeenCalledTimes(callsBeforePause);
  });

  it("keeps cached image when server responds with unchanged: true", async () => {
    framesRpc
      .mockResolvedValueOnce({
        pollAfterMs: 4_000,
        frames: [
          {
            botId: "bot-1",
            botName: "Worker",
            botColor: "#111111",
            avatarSet: null,
            workStatus: "working",
            computerId: "c-1",
            computerStatus: "working",
            heldForTakeover: false,
            frameDataUrl: "data:image/jpeg;base64,SlBFRw==",
            frameHash: "hash-a",
            unchanged: false,
            capturedAt: "2026-05-01T10:00:00.000Z",
            fromTurn: true,
            stale: false,
          },
        ],
      })
      .mockResolvedValueOnce({
        pollAfterMs: 4_000,
        frames: [
          {
            botId: "bot-1",
            botName: "Worker",
            botColor: "#111111",
            avatarSet: null,
            workStatus: "working",
            computerId: "c-1",
            computerStatus: "working",
            heldForTakeover: false,
            frameDataUrl: null,
            frameHash: "hash-a",
            unchanged: true,
            capturedAt: "2026-05-01T10:00:04.000Z",
            fromTurn: false,
            stale: false,
          },
        ],
      });

    await renderPage();
    expect(container!.querySelector<HTMLImageElement>("img")?.src).toBe(
      "data:image/jpeg;base64,SlBFRw==",
    );

    await act(async () => {
      vi.advanceTimersByTime(4_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(framesRpc).toHaveBeenCalledTimes(2);
    expect(framesRpc.mock.calls[1]?.[0]).toMatchObject({ knownHashes: { "bot-1": "hash-a" } });
    expect(container!.querySelector<HTMLImageElement>("img")?.src).toBe(
      "data:image/jpeg;base64,SlBFRw==",
    );
  });
});
