// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }) };
});
vi.mock("../../lib/dictation", () => ({
  dictation: { subscribeLevel: () => () => undefined },
}));

import { DictationPill } from "./DictationPill";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = Partial<Parameters<typeof DictationPill>[0]>;

async function mount(props: Props = {}) {
  const onStart = vi.fn();
  const onFinish = vi.fn();
  const onCancel = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (next: Props) =>
    act(async () =>
      root.render(
        <DictationPill
          state="idle"
          live={false}
          onStart={onStart}
          onFinish={onFinish}
          onCancel={onCancel}
          {...next}
        />,
      ),
    );
  await render(props);
  const button = host.querySelector("button") as HTMLButtonElement;
  return {
    button,
    onStart,
    onFinish,
    onCancel,
    rerender: render,
    unmount: () => act(async () => root.unmount()),
  };
}

function pointer(type: string, init: { clientX?: number } = {}) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: init.clientX ?? 0 });
  Object.assign(event, { pointerId: 1, isPrimary: true, pointerType: "mouse" });
  return event;
}

beforeEach(() => {
  // jsdom has no canvas; the waveform is drawn only in a real browser.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it("starts on a press and keeps listening after a quick tap", async () => {
  const { button, onStart, onFinish, unmount } = await mount();
  expect(button.getAttribute("aria-label")).toBe("Dictate");
  await act(async () => button.dispatchEvent(pointer("pointerdown")));
  expect(onStart).toHaveBeenCalledTimes(1);
  await act(async () => button.dispatchEvent(pointer("pointerup")));
  expect(onFinish).not.toHaveBeenCalled();
  await unmount();
});

it("stops when a long press is let go, but only once the microphone is open", async () => {
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);

  // The press that starts the recording is the one held; letting go during a permission prompt must not stop it.
  const waiting = await mount();
  await act(async () => waiting.button.dispatchEvent(pointer("pointerdown")));
  await waiting.rerender({ state: "listening", live: false });
  now += 800;
  await act(async () => waiting.button.dispatchEvent(pointer("pointerup")));
  expect(waiting.onFinish).not.toHaveBeenCalled();
  await waiting.unmount();

  const held = await mount();
  await act(async () => held.button.dispatchEvent(pointer("pointerdown")));
  await held.rerender({ state: "listening", live: true });
  now += 800;
  await act(async () => held.button.dispatchEvent(pointer("pointerup")));
  expect(held.onFinish).toHaveBeenCalledTimes(1);
  await held.unmount();
});

it("a tap while listening stops it", async () => {
  const { button, onFinish, unmount } = await mount({ state: "listening", live: true });
  expect(button.getAttribute("aria-label")).toBe("Stop dictation");
  expect(button.getAttribute("aria-pressed")).toBe("true");
  await act(async () => button.dispatchEvent(pointer("pointerdown")));
  await act(async () => button.dispatchEvent(pointer("pointerup")));
  expect(onFinish).toHaveBeenCalledTimes(1);
  await unmount();
});

it("sliding left while held cancels, and Escape cancels too", async () => {
  const slid = await mount({ state: "listening", live: true });
  await act(async () => slid.button.dispatchEvent(pointer("pointerdown", { clientX: 200 })));
  await act(async () => slid.button.dispatchEvent(pointer("pointermove", { clientX: 100 })));
  expect(slid.onCancel).toHaveBeenCalledTimes(1);
  await slid.unmount();

  const keyed = await mount({ state: "listening", live: true });
  await act(async () =>
    keyed.button.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  expect(keyed.onCancel).toHaveBeenCalledTimes(1);
  await keyed.unmount();
});

it("toggles from the keyboard and is inert while the words are being transcribed", async () => {
  const idle = await mount();
  await act(async () =>
    idle.button.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })),
  );
  expect(idle.onStart).toHaveBeenCalledTimes(1);
  await idle.unmount();

  const busy = await mount({ state: "transcribing" });
  expect(busy.button.disabled).toBe(true);
  expect(busy.button.getAttribute("aria-busy")).toBe("true");
  await busy.unmount();
});
