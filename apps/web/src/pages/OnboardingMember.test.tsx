// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  me: vi.fn(),
  botsList: vi.fn(async () => []),
  begin: vi.fn(async () => ({
    status: "active",
    track: "member",
    current: null,
    steps: {},
    botId: "bot-1",
  })),
}));

vi.mock("../lib/rpc", () => ({
  rpc: {
    me: api.me,
    models: { list: vi.fn(async () => []) },
    memory: { list: vi.fn(async () => []) },
    bots: { list: api.botsList },
    onboarding: { begin: api.begin },
  },
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values);
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children?: ReactNode }) => children,
    Plural: ({ one, other, value }: { one: string; other: string; value: number }) =>
      value === 1 ? one : other,
  };
});

import { OnboardingPage } from "./Onboarding";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  for (const mock of Object.values(api)) mock.mockClear();
});

async function arrive(me: Record<string, unknown>) {
  api.me.mockResolvedValue({ billingEnabled: false, needsModel: false, ...me });
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          <Route path="/app/:botId" element={<p data-testid="chat">chat</p>} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}

it("greets a person invited into the workspace instead of asking about the business", async () => {
  await arrive({ isSpaceOwner: false, needsSignupSurvey: true });

  // The server makes the Orbe and picks the onboarding that fits who the person is.
  expect(api.begin).toHaveBeenCalledWith({ locale: "en" });
  expect(host.querySelector('[data-testid="chat"]')).not.toBeNull();
});

it("keeps the workspace owner's focus question", async () => {
  await arrive({ isSpaceOwner: true, needsSignupSurvey: false });
  // The owner is asked about the business first, so no bot is created yet.
  expect(api.begin).not.toHaveBeenCalled();
});
