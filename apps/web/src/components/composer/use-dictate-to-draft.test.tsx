// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  watchers: new Set<(snapshot: { status: string; transcript: string; error?: string }) => void>(),
  onFinal: undefined as undefined | ((text: string) => void),
  listen: vi.fn(),
  submitHold: vi.fn(),
  stop: vi.fn(),
  error: vi.fn(),
}));

vi.mock("../../lib/dictation", () => ({
  dictation: {
    subscribe: (watcher: (snapshot: { status: string; transcript: string }) => void) => {
      fake.watchers.add(watcher);
      return () => fake.watchers.delete(watcher);
    },
    listen: (options: { onFinal: (text: string) => void }) => {
      fake.onFinal = options.onFinal;
      return fake.listen(options);
    },
    submitHold: fake.submitHold,
    stop: fake.stop,
  },
}));
vi.mock("@althius/ui-web", () => ({ toast: { error: fake.error } }));

import { type DictateState, useDictateToDraft } from "./use-dictate-to-draft";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const emit = (snapshot: { status: string; transcript: string; error?: string }) =>
  act(async () => {
    for (const watcher of fake.watchers) watcher(snapshot);
  });

let handle: {
  state: DictateState;
  live: boolean;
  toggle: () => void;
  start: () => void;
  finish: () => void;
  cancel: () => void;
};
function Probe({ onText }: { onText: (text: string) => void }) {
  handle = useDictateToDraft({ transcribe: true, onText });
  return null;
}

async function mount(onText = vi.fn()) {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<Probe onText={onText} />));
  return { onText, unmount: () => act(async () => root.unmount()) };
}

afterEach(() => {
  fake.watchers.clear();
  for (const mock of [fake.listen, fake.submitHold, fake.stop, fake.error]) mock.mockReset();
});

it("starts listening through the voice provider, stops on the second tap, and hands over the words", async () => {
  const { onText, unmount } = await mount();
  await act(async () => handle.toggle());
  expect(fake.listen).toHaveBeenCalledWith(
    expect.objectContaining({ mode: "hold", transcribe: true, preferServer: true }),
  );
  expect(handle.state).toBe("listening");

  await emit({ status: "listening", transcript: "" });
  await act(async () => handle.toggle());
  expect(fake.submitHold).toHaveBeenCalledTimes(1);

  await emit({ status: "transcribing", transcript: "" });
  expect(handle.state).toBe("transcribing");
  act(() => fake.onFinal?.("Olá, tudo bem?"));
  await emit({ status: "idle", transcript: "" });
  expect(onText).toHaveBeenCalledWith("Olá, tudo bem?");
  expect(handle.state).toBe("idle");
  await unmount();
});

it("says why it stopped when dictation fails", async () => {
  const { unmount } = await mount();
  await act(async () => handle.toggle());
  await emit({ status: "listening", transcript: "" });
  await emit({ status: "idle", transcript: "", error: "Microphone failed" });
  expect(fake.error).toHaveBeenCalledWith("Microphone failed", expect.anything());
  expect(handle.state).toBe("idle");
  await unmount();
});

it("cancels a recording that is still going when the composer goes away", async () => {
  const { unmount } = await mount();
  await act(async () => handle.toggle());
  await unmount();
  expect(fake.stop).toHaveBeenCalledWith("cancel");
});

it("is live only once the microphone is really open, and cancelling drops the recording", async () => {
  const { onText, unmount } = await mount();
  await act(async () => handle.start());
  expect(handle.state).toBe("listening");
  expect(handle.live).toBe(false);

  await emit({ status: "listening", transcript: "" });
  expect(handle.live).toBe(true);

  await act(async () => handle.cancel());
  expect(fake.stop).toHaveBeenCalledWith("cancel");
  expect(handle.state).toBe("idle");
  expect(handle.live).toBe(false);
  expect(onText).not.toHaveBeenCalled();
  await unmount();
});

it("can be cancelled before the microphone has opened", async () => {
  const { unmount } = await mount();
  await act(async () => handle.start());
  await act(async () => handle.cancel());
  expect(fake.stop).toHaveBeenCalledWith("cancel");
  expect(handle.state).toBe("idle");
  await unmount();
});
