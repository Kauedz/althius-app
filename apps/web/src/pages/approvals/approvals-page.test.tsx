// @vitest-environment jsdom

import type { ContentPost, ProspectReplyDraft, Sequence } from "@althius/contracts";
import { ApprovalQueueItemSchema, DEFAULT_SCHEDULE } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  approvals: {
    list: vi.fn(),
    prospectDrafts: {
      list: vi.fn(),
      update: vi.fn(),
      approve: vi.fn(),
      reject: vi.fn(),
    },
  },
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
  for (const fn of Object.values(api.approvals.prospectDrafts)) fn.mockReset();
  api.approvals.prospectDrafts.list.mockResolvedValue([]);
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

  it("renders editable prospect drafts, sends edited text on approve, rejects cleanly, and warns when sender is missing", async () => {
    const draft = (overrides: Partial<ProspectReplyDraft> = {}): ProspectReplyDraft => ({
      id: "draft-1",
      spaceId: "space-1",
      accountId: "acc-1",
      accountName: "Acme Cargas",
      accountDomain: "acme.example",
      contactId: "c-1",
      contactName: "Ana Lima",
      botId: "bot-1",
      botName: "BDR",
      routineId: "rt-1",
      routineName: "Preparar resposta",
      funnelEventId: "fe-1",
      eventType: "inbound_reply",
      mode: "suggest",
      status: "pending",
      channel: "email",
      linkedinKind: "message",
      recipientName: "Ana Lima",
      recipientAddress: "ana@acme.example",
      hasSenderAccount: true,
      subject: "Re: Acme Cargas",
      body: "Oi Ana, podemos falar amanhã?",
      originalBody: "Oi Ana, podemos falar amanhã?",
      contextSummary: "Resposta inbound de Acme Cargas.",
      missingDataNote: null,
      autoReviewDecision: null,
      autoReviewReason: null,
      usedModel: true,
      modelProvider: "openai",
      modelId: "gpt-4o-mini",
      senderUserId: "user-1",
      senderUserName: "Ada",
      approvedByUserId: null,
      approvedByUserName: null,
      approvedAt: null,
      rejectedByUserId: null,
      rejectedAt: null,
      sentAt: null,
      interactionId: null,
      errorMessage: null,
      createdAt: "2026-11-23T10:00:00.000Z",
      updatedAt: "2026-11-23T10:00:00.000Z",
      ...overrides,
    });

    api.sequences.list.mockResolvedValue([]);
    api.approvals.prospectDrafts.list.mockResolvedValue([
      draft(),
      draft({
        id: "draft-no-sender",
        channel: null,
        hasSenderAccount: false,
        recipientAddress: null,
        missingDataNote: "Nenhum remetente conectado.",
      }),
    ]);
    api.approvals.prospectDrafts.approve.mockResolvedValue(draft({ status: "sent" }));
    api.approvals.prospectDrafts.reject.mockResolvedValue(draft({ status: "rejected" }));

    await mount();

    expect(container.querySelector('[data-testid="prospect-draft-draft-1"]')).toBeTruthy();
    expect(container.textContent).toContain("Ana Lima");
    expect(container.textContent).toContain(
      "Connect a sender account to send directly from Approvals.",
    );
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="approve-draft-draft-1"]')?.disabled,
    ).toBe(true);

    // Edit subject & body before approving
    const subjectInput = container.querySelector<HTMLInputElement>("#draft-subject-draft-1")!;
    const bodyInput = container.querySelector<HTMLTextAreaElement>("#draft-body-draft-1")!;
    const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!
      .set!;
    const setTextareaValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    await act(async () => {
      setInputValue.call(subjectInput, "Horários para amanhã");
      subjectInput.dispatchEvent(new Event("input", { bubbles: true }));
      setTextareaValue.call(bodyInput, "Oi Ana, terça às 10h fica bom?");
      bodyInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="approve-draft-draft-1"]')?.disabled,
    ).toBe(false);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="approve-draft-draft-1"]')?.click();
    });
    expect(api.approvals.prospectDrafts.approve).toHaveBeenCalledWith({
      id: "draft-1",
      subject: "Horários para amanhã",
      body: "Oi Ana, terça às 10h fica bom?",
    });

    // Draft without sender has approve disabled, but can still be rejected
    const disabledApprove = container.querySelector<HTMLButtonElement>(
      '[data-testid="approve-draft-draft-no-sender"]',
    )!;
    expect(disabledApprove.disabled).toBe(true);
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="reject-draft-draft-no-sender"]')
        ?.click();
    });
    expect(api.approvals.prospectDrafts.reject).toHaveBeenCalledWith({ id: "draft-no-sender" });
  });
});
