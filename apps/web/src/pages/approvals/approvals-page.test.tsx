// @vitest-environment jsdom

import type { ContentPost, Sequence } from "@althius/contracts";
import { ApprovalQueueItemSchema, DEFAULT_SCHEDULE } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  approvals: { list: vi.fn() },
  threads: { answer: vi.fn() },
  sequences: {
    list: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    end: vi.fn(),
  },
}));
vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { ApprovalsPage } from "./approvals-page";

const proposed = (id: string, name: string): Sequence => ({
  id,
  accountId: "acc-1",
  accountName: "Acme Cargas",
  accountDomain: "acme.example",
  schedule: DEFAULT_SCHEDULE,
  name,
  status: "proposed",
  pauseReason: null,
  endedBy: null,
  approvedAt: null,
  nextStep: null,
  createdByName: "Chief",
  createdAt: "2026-10-31T00:00:00.000Z",
  steps: [],
});

let container: HTMLDivElement;
let root: Root;

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ApprovalsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const fn of Object.values(api.sequences)) fn.mockReset();
  api.approvals.list.mockReset();
  api.approvals.list.mockResolvedValue([]);
  api.threads.answer.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label);

describe("ApprovalsPage", () => {
  it("asks only for the proposed sequences", async () => {
    api.sequences.list.mockResolvedValue([proposed("a", "Acme outreach")]);
    await mount();
    expect(api.sequences.list).toHaveBeenCalledWith({ status: "proposed" }, expect.anything());
    expect(container.textContent).toContain("Acme outreach");
    expect(container.textContent).toContain("Acme Cargas");
  });

  it("links each proposal to its own page", async () => {
    api.sequences.list.mockResolvedValue([proposed("a", "Acme outreach")]);
    await mount();
    expect(container.querySelector("article h3 a")?.getAttribute("href")).toBe("/app/sequencias/a");
  });

  it("approves one and reads the queue again", async () => {
    api.sequences.list.mockResolvedValue([proposed("a", "Acme outreach")]);
    api.sequences.approve.mockResolvedValue({});
    await mount();
    await act(async () => button("Approve")?.click());
    expect(api.sequences.approve).toHaveBeenCalledWith({ id: "a" });
    expect(api.sequences.list.mock.calls.length).toBeGreaterThan(1);
  });

  it("rejects one", async () => {
    api.sequences.list.mockResolvedValue([proposed("a", "Acme outreach")]);
    api.sequences.reject.mockResolvedValue({});
    await mount();
    await act(async () => button("Reject")?.click());
    expect(api.sequences.reject).toHaveBeenCalledWith({ id: "a" });
  });

  it("says nothing is waiting when the queue is empty", async () => {
    api.sequences.list.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain("Nothing waiting for you");
  });

  it("writes the empty note by hand", async () => {
    api.sequences.list.mockResolvedValue([]);
    await mount();
    const note = [...container.querySelectorAll("p")].find(
      (p) => p.textContent === "Nothing waiting for you",
    );
    expect(note?.classList.contains("font-hand")).toBe(true);
  });

  describe("each card", () => {
    const withSteps = (): Sequence => ({
      ...proposed("a", "Acme outreach"),
      steps: [
        {
          id: "s1",
          order: 1,
          channel: "email",
          linkedinKind: "message",
          contactId: null,
          delayDays: 0,
          title: "Intro",
          subject: "Quick question about freight",
          body: "Hi",
          status: "pending",
          sentAt: null,
        },
        {
          id: "s2",
          order: 2,
          channel: "whatsapp",
          linkedinKind: "message",
          contactId: null,
          delayDays: 2,
          title: "Nudge",
          subject: null,
          body: "Oi",
          status: "pending",
          sentAt: null,
        },
        {
          id: "s3",
          order: 3,
          channel: "email",
          linkedinKind: "message",
          contactId: null,
          delayDays: 3,
          title: "Last",
          subject: null,
          body: "Bye",
          status: "pending",
          sentAt: null,
        },
      ],
    });

    it("shows whose it is, the channels it goes out on, how many steps and who proposed it", async () => {
      api.sequences.list.mockResolvedValue([withSteps()]);
      await mount();
      const card = container.querySelector("article");
      expect(card?.textContent).toContain("Acme Cargas");
      expect(card?.textContent).toContain("3 steps");
      expect(card?.textContent).toContain("Proposed by Chief");
      // E-mail twice and WhatsApp once: each channel is drawn once.
      expect(
        [...(card?.querySelectorAll("svg[data-channel]") ?? [])].map((icon) =>
          icon.getAttribute("data-channel"),
        ),
      ).toEqual(["email", "whatsapp"]);
      expect(card?.textContent).toContain("Quick question about freight");
    });

    it("does not print the whole sequence: its messages are read on its own page", async () => {
      api.sequences.list.mockResolvedValue([withSteps()]);
      await mount();
      expect(container.textContent).not.toContain("Nudge");
      expect(container.textContent).not.toContain("Bye");
    });

    it("opens the sequence from anywhere on the card, with the decisions kept above that link", async () => {
      api.sequences.list.mockResolvedValue([withSteps()]);
      await mount();
      const link = container.querySelector("article h3 a");
      expect(link?.className).toContain("after:absolute");
      expect(link?.className).toContain("after:inset-0");
      expect(button("Approve")?.closest('[class~="z-1"]')).not.toBeNull();
    });

    it("lays the cards out in a grid", async () => {
      api.sequences.list.mockResolvedValue([withSteps(), proposed("b", "Beta outreach")]);
      await mount();
      expect(container.querySelectorAll("ul > li")).toHaveLength(2);
      expect(container.querySelector("ul")?.className).toContain("grid");
    });
  });

  it("lists what a chat waits on, answers it from here and links to that chat", async () => {
    api.sequences.list.mockResolvedValue([]);
    api.approvals.list.mockResolvedValue([
      {
        runId: "run-1",
        messageId: "msg-1",
        botId: "bot-1",
        botName: "Orbe",
        groupId: null,
        createdAt: "2026-10-31T00:00:00.000Z",
        block: {
          kind: "ask",
          text: "Review before web_fetch",
          approvalEffectId: "effect-1",
          approvalAction: { tool: "web_fetch", target: "example.test" },
          reviewCode: "new_site",
          status: "pending",
          actions: [
            { id: "allow", label: "Allow once" },
            { id: "deny", label: "Deny" },
          ],
        },
      },
    ]);
    api.threads.answer.mockResolvedValue({});
    await mount();
    expect(container.textContent).toContain("example.test");
    expect(container.querySelector('a[href="/app/bot-1"]')?.textContent).toContain("Orbe");
    await act(async () => button("Allow once")?.click());
    expect(api.threads.answer).toHaveBeenCalledWith({
      botId: "bot-1",
      runId: "run-1",
      messageId: "msg-1",
      answer: "allow",
    });
  });

  it("says nothing waits only when neither chats nor sequences wait", async () => {
    api.sequences.list.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain("Nothing waiting for you");
  });

  it("supports typed ChatApproval | SequenceProposal | PostProposal queue items", async () => {
    const post: ContentPost = {
      id: "post-1",
      spaceId: "space-1",
      channelId: null,
      platform: "linkedin",
      format: "post",
      title: "Launch announcement",
      caption: "Althius marketing launch caption",
      hashtags: [],
      status: "proposed",
      scheduledAt: "2026-11-20T12:00:00.000Z",
      publishedAt: null,
      externalPostId: null,
      externalUrl: null,
      approvedByUserId: null,
      approvedAt: null,
      approvedHash: null,
      proposedByBotId: "bot-1",
      lastError: null,
      attempts: 0,
      createdAt: "2026-11-18T12:00:00.000Z",
      updatedAt: "2026-11-18T12:00:00.000Z",
      assets: [],
    };
    expect(ApprovalQueueItemSchema.parse({ kind: "post", post }).kind).toBe("post");
    api.sequences.list.mockResolvedValue([]);
    const onApprove = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <ApprovalsPage posts={[post]} onApprovePost={onApprove} />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(container.textContent).toContain("Launch announcement");
    await act(async () => button("Approve")?.click());
    expect(onApprove).toHaveBeenCalledWith("post-1");
  });
});
