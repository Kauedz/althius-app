// @vitest-environment jsdom

import type { ComponentProps } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  memory: {
    list: vi.fn(async () => [] as unknown[]),
    save: vi.fn(async () => ({})),
  },
}));
vi.mock("../lib/rpc", () => ({ rpc: api }));
vi.mock("../lib/discovery/use-cnae-synonyms", () => ({
  useCnaeSynonyms: () => ({
    data: { activityByCode: (code: string) => ({ title: `Atividade ${code}` }) },
    loading: false,
    error: null,
  }),
}));
vi.mock("../pages/accounts/discovery-filters", () => ({
  CnaePicker: ({ onChange }: { onChange: (next: string[]) => void }) => (
    <button type="button" data-testid="pick-cnae" onClick={() => onChange(["4930202"])}>
      pick
    </button>
  ),
}));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: unknown }) => children,
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
}));
vi.mock("@althius/ui-web", () => ({
  Button: (props: ComponentProps<"button">) => <button type="button" {...props} />,
  Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
  NativeSelect: (props: ComponentProps<"select">) => <select {...props} />,
  NativeSelectOption: (props: ComponentProps<"option">) => <option {...props} />,
}));

import { BusinessQuestions } from "./BusinessQuestions";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((item) => item.textContent === label);

it("asks what the company sells and who buys it, and saves the answers in the company profile", async () => {
  const onDone = vi.fn();
  await act(async () => root.render(<BusinessQuestions onDone={onDone} />));
  expect(container.textContent).toContain("What do you sell?");
  expect(container.textContent).toContain("Who buys it?");
  expect(button("Continue")?.disabled).toBe(true);
  const textarea = container.querySelector("textarea");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
      textarea,
      "Software de frota",
    );
    textarea?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="pick-cnae"]')?.click(),
  );
  const select = container.querySelector("select");
  await act(async () => {
    if (select) select.value = "SP";
    select?.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => container.querySelector("form")?.requestSubmit());
  expect(api.memory.save).toHaveBeenCalledWith(
    expect.objectContaining({ scope: "user", path: "vault/company.md" }),
  );
  const saved = (api.memory.save.mock.calls[0] as unknown as [{ content: string }])[0].content;
  expect(saved).toContain("Software de frota");
  expect(saved).toContain("Atividade 4930202");
  expect(saved).toContain("São Paulo");
  expect(onDone).toHaveBeenCalledWith({
    sells: "Software de frota",
    activities: [{ code: "4930202", title: "Atividade 4930202" }],
    state: "SP",
  });
});

it("can be left for later without saving anything", async () => {
  const onDone = vi.fn();
  await act(async () => root.render(<BusinessQuestions onDone={onDone} />));
  await act(async () => button("Skip")?.click());
  expect(onDone).toHaveBeenCalledWith(null);
  expect(api.memory.save).not.toHaveBeenCalled();
});

it("goes on even when the profile cannot be saved", async () => {
  api.memory.list.mockRejectedValueOnce(new Error("offline"));
  const onDone = vi.fn();
  await act(async () => root.render(<BusinessQuestions onDone={onDone} />));
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="pick-cnae"]')?.click(),
  );
  await act(async () => container.querySelector("form")?.requestSubmit());
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ state: "" }));
});
