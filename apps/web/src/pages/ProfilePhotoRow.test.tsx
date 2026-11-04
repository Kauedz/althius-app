// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const updateUser = vi.fn();

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (strings: TemplateStringsArray) => strings.join("") }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@althius/ui-web", () => ({
  Button: ({ children, ...props }: React.ComponentProps<"button">) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
}));
vi.mock("../components/SettingsRows", () => ({
  SettingsRow: ({ label, control }: { label: ReactNode; control: ReactNode }) => (
    <div>
      {label}
      {control}
    </div>
  ),
}));
vi.mock("../lib/auth", () => ({ authClient: { updateUser: (arg: unknown) => updateUser(arg) } }));

import { ProfilePhotoRow } from "./ProfilePhotoRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  updateUser.mockReset();
});

const button = (label: string) =>
  [...host.querySelectorAll("button")].find((item) => item.textContent === label);

it("offers Remove only when there is a photo, and removing clears it and refreshes the session", async () => {
  const onSaved = vi.fn(async () => undefined);
  updateUser.mockResolvedValue({ error: null });

  act(() => root.render(<ProfilePhotoRow image={null} onSaved={onSaved} />));
  expect(button("Change")).toBeDefined();
  expect(button("Remove")).toBeUndefined();

  act(() => root.render(<ProfilePhotoRow image="data:image/jpeg;base64,AAAA" onSaved={onSaved} />));
  await act(async () => button("Remove")!.click());
  expect(updateUser).toHaveBeenCalledWith({ image: null });
  expect(onSaved).toHaveBeenCalledOnce();
});

it("says so when the photo cannot be saved", async () => {
  updateUser.mockResolvedValue({ error: { message: "nope" } });
  act(() => root.render(<ProfilePhotoRow image="data:image/jpeg;base64,AAAA" />));
  await act(async () => button("Remove")!.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not update photo");
});
