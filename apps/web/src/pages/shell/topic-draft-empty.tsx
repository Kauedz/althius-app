// OpenBot: conversation.threads.view.newPlaceholder ("Novo tópico com {name}") na aba de rascunho.
import { Trans } from "@lingui/react/macro";
import { Split } from "lucide-react";

/** What a new-topic draft shows until its first message starts the topic. */
export function TopicDraftEmpty({ name }: { name: string }) {
  return (
    <div data-testid="topic-draft" className="grid flex-1 place-items-center px-6">
      <div className="flex max-w-sm flex-col items-center gap-2 text-center">
        <span className="grid size-10 place-items-center rounded-full bg-foreground/[0.05] text-muted-foreground">
          <Split aria-hidden="true" className="size-5" />
        </span>
        <h2 className="text-[17px] font-semibold text-foreground">
          <Trans>New topic with {name}</Trans>
        </h2>
        <p className="text-[14px] leading-5 text-muted-foreground">
          <Trans>
            Write below to start a separate conversation. The main chat stays as it is, and you can
            come back to it in the tabs above.
          </Trans>
        </p>
      </div>
    </div>
  );
}
