// @vitest-environment jsdom

import type { ContentPost } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  posts: [] as ContentPost[],
  approvePost: vi.fn(),
  rejectPost: vi.fn(),
  deletePost: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("@lingui/core/macro", () => ({
  t: (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, ""),
}));
vi.mock("@althius/ui-web", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@althius/ui-web")>()),
  toast: hoisted.toast,
}));
vi.mock("../../lib/marketing/use-marketing-calendar", () => ({
  useMarketingPosts: () => ({
    posts: hoisted.posts,
    approvePost: hoisted.approvePost,
    rejectPost: hoisted.rejectPost,
    deletePost: hoisted.deletePost,
  }),
}));
vi.mock("../approvals/approvals-page", () => ({
  ApprovalsPage: ({
    posts,
    onApprovePost,
    onRejectPost,
    onDeletePost,
  }: {
    posts: ContentPost[];
    onApprovePost: (id: string) => void;
    onRejectPost: (id: string) => void;
    onDeletePost: (id: string) => void;
  }) => (
    <ul>
      {posts.map((post) => (
        <li key={post.id} data-testid="post">
          {post.title}
          <button type="button" onClick={() => onApprovePost(post.id)}>
            approve-{post.id}
          </button>
          <button type="button" onClick={() => onRejectPost(post.id)}>
            reject-{post.id}
          </button>
          <button type="button" onClick={() => onDeletePost(post.id)}>
            delete-{post.id}
          </button>
        </li>
      ))}
    </ul>
  ),
}));

import { ApprovalsWithMarketingPosts } from "./module-page";

function post(id: string, status: ContentPost["status"]): ContentPost {
  return {
    id,
    spaceId: "space-1",
    channelId: null,
    platform: "linkedin",
    format: "post",
    title: `Post ${id}`,
    caption: "caption",
    hashtags: [],
    status,
    scheduledAt: null,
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
}

let container: HTMLDivElement;
let root: Root;

function click(label: string) {
  const target = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === label,
  );
  target?.click();
}

describe("Approvals with marketing posts", () => {
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    hoisted.posts = [post("p1", "proposed"), post("p2", "approved"), post("p3", "rejected")];
    vi.clearAllMocks();
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists only posts still waiting for a decision", async () => {
    await act(async () => root.render(<ApprovalsWithMarketingPosts />));
    const rows = container.querySelectorAll('[data-testid="post"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain("Post p1");
  });

  it("approves, rejects and deletes with a toast for each outcome", async () => {
    hoisted.approvePost.mockResolvedValue(undefined);
    hoisted.rejectPost.mockResolvedValue(undefined);
    hoisted.deletePost.mockResolvedValue(undefined);
    await act(async () => root.render(<ApprovalsWithMarketingPosts />));
    await act(async () => click("approve-p1"));
    expect(hoisted.approvePost).toHaveBeenCalledWith("p1");
    expect(hoisted.toast.success).toHaveBeenCalledWith("Post approved");
    await act(async () => click("reject-p1"));
    expect(hoisted.rejectPost).toHaveBeenCalledWith("p1");
    expect(hoisted.toast.success).toHaveBeenCalledWith("Post rejected");
    await act(async () => click("delete-p1"));
    expect(hoisted.deletePost).toHaveBeenCalledWith("p1");
    expect(hoisted.toast.success).toHaveBeenCalledWith("Post deleted");
  });

  it("explains a refused approval instead of failing silently", async () => {
    hoisted.approvePost.mockRejectedValue(
      new Error("needs_reconnect: Channel must be connected before approval."),
    );
    await act(async () => root.render(<ApprovalsWithMarketingPosts />));
    await act(async () => click("approve-p1"));
    expect(hoisted.toast.error).toHaveBeenCalledWith(
      "Connect this post's channel in Marketing before approving it.",
    );
  });
});
