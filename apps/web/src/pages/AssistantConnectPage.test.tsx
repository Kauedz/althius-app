// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { AssistantConnectPage } from "./AssistantConnectPage";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  client: vi.fn(),
  chooseSpace: vi.fn(),
  spaces: vi.fn(),
  assign: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("../lib/auth", () => ({ authClient: { $fetch: mocks.fetch } }));
vi.mock("../lib/rpc", () => ({
  rpc: {
    assistants: { client: mocks.client, chooseSpace: mocks.chooseSpace },
    spaces: { list: mocks.spaces },
  },
}));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.reduce((text, part, i) => text + (i ? String(values[i - 1]) : "") + part, ""),
  }),
}));
vi.mock("@althius/ui-web", async () => {
  const { createElement } = await import("react");
  return {
    BrandPulse: () => createElement("span", null, "…"),
    Spinner: () => createElement("span", null, "…"),
    Button: ({
      children,
      onClick,
      disabled,
    }: {
      children: ReactNode;
      onClick: () => void;
      disabled?: boolean;
    }) => createElement("button", { onClick, disabled }, children),
  };
});

const QUERY = "?client_id=client-1&scope=althius%3Aread&exp=1&sig=abc";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("location", { assign: mocks.assign, replace: mocks.replace });
  mocks.fetch.mockResolvedValue({ data: { url: "https://assistant.example/callback?code=1" } });
});

async function open(step: string) {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/connect/${step}${QUERY}`]}>
        <Routes>
          <Route path="/connect/:step" element={<AssistantConnectPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  return { host, root };
}

const button = (host: HTMLElement, label: string) =>
  Array.from(host.querySelectorAll("button")).find((item) => item.textContent === label);

it("carries the signed request on to the authorization server after sign-in", async () => {
  const { root } = await open("sign-in");
  expect(mocks.replace).toHaveBeenCalledWith(`/api/auth/oauth2/authorize${QUERY}`);
  await act(async () => root.unmount());
});

it("names the assistant and where it sends the person, and allows only when asked to", async () => {
  mocks.client.mockResolvedValue({ name: "Claude", redirectHost: "claude.ai" });
  const { host, root } = await open("consent");
  await vi.waitFor(() => expect(host.textContent).toContain("Claude"));
  expect(host.textContent).toContain("claude.ai");
  expect(mocks.client).toHaveBeenCalledWith({ clientId: "client-1" });
  expect(mocks.fetch).not.toHaveBeenCalled();

  await act(async () => button(host, "Allow")?.click());
  expect(mocks.fetch).toHaveBeenCalledWith("/oauth2/consent", {
    method: "POST",
    body: { accept: true, oauth_query: QUERY.slice(1) },
  });
  expect(mocks.assign).toHaveBeenCalledWith("https://assistant.example/callback?code=1");
  await act(async () => root.unmount());
});

it("sends a refusal to the authorization server as a refusal", async () => {
  mocks.client.mockResolvedValue({ name: "Claude", redirectHost: null });
  const { host, root } = await open("consent");
  await vi.waitFor(() => expect(button(host, "Cancel")).toBeDefined());
  await act(async () => button(host, "Cancel")?.click());
  expect(mocks.fetch).toHaveBeenCalledWith("/oauth2/consent", {
    method: "POST",
    body: { accept: false, oauth_query: QUERY.slice(1) },
  });
  await act(async () => root.unmount());
});

it("goes straight on for a person with one space, remembering it first", async () => {
  mocks.spaces.mockResolvedValue({ spaces: [{ id: "space-1", name: "Sales" }] });
  mocks.chooseSpace.mockResolvedValue({ ok: true });
  const { root } = await open("space");
  await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
  expect(mocks.chooseSpace).toHaveBeenCalledWith({ spaceId: "space-1" });
  expect(mocks.fetch).toHaveBeenCalledWith("/oauth2/continue", {
    method: "POST",
    body: { postLogin: true, oauth_query: QUERY.slice(1) },
  });
  await act(async () => root.unmount());
});

it("lets a person with several spaces choose, and does nothing until they do", async () => {
  mocks.spaces.mockResolvedValue({
    spaces: [
      { id: "space-1", name: "Sales" },
      { id: "space-2", name: "Support" },
    ],
  });
  mocks.chooseSpace.mockResolvedValue({ ok: true });
  const { host, root } = await open("space");
  await vi.waitFor(() => expect(host.textContent).toContain("Support"));
  expect(mocks.chooseSpace).not.toHaveBeenCalled();
  expect(mocks.fetch).not.toHaveBeenCalled();
  await act(async () => button(host, "Support")?.click());
  expect(mocks.chooseSpace).toHaveBeenCalledWith({ spaceId: "space-2" });
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});
