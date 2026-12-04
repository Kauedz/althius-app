// Copiado do OpenBot: packages/ui/src/features/conversation/threads/thread-types.ts -> apps/web/src/components/threads/thread-types.ts
// O Althius ainda não tem motivos de espera por tópico nem painel lateral; os tipos ficam iguais.

export type ThreadWaitReason = "question" | "approval" | "takeover";

export type ThreadStatus =
  | { kind: "idle" }
  | { kind: "working" }
  | { kind: "queued" }
  | { kind: "waiting"; reason: ThreadWaitReason }
  | { kind: "awaiting" }
  | { kind: "failed" };

export interface ThreadItem {
  id: string;
  kind: "side" | "draft";
  title: string;
  updatedAt: string;
  status: ThreadStatus;
  unread?: number | undefined;
}

export function threadBusy(status: ThreadStatus): boolean {
  return status.kind === "working" || status.kind === "waiting";
}

export interface ThreadHeaderProps {
  tabs: readonly ThreadItem[];
  activeId: string;
  canStartNew: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseToTheRight: (id: string) => void;
  onMove: (id: string, index: number) => void;
  onToSide?: ((id: string) => void) | undefined;
  onToChat?: ((id: string) => void) | undefined;
  onArchive?: ((id: string) => void) | undefined;
  onRename?: ((id: string, title: string) => void) | undefined;
}

export const MAIN_THREAD_ID = "main";
export const DRAFT_THREAD_ID = "draft";
