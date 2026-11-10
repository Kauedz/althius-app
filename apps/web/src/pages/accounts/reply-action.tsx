import type { InteractionChannel } from "@althius/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ArrowUpRight, Check, ChevronDown } from "lucide-react";
import { addressText, type ContactAddress, emailHref } from "../../lib/accounts/contact-links";

/** A call and a mail app open in this tab's handler; Gmail, WhatsApp and LinkedIn in a new tab. */
const opensHere = (channel: InteractionChannel, gmail: boolean) =>
  channel === "phone" || (channel === "email" && !gmail);

/**
 * The button that opens the conversation with this person where it happened. With one address it is a link; with
 * more (two numbers, a work and a personal e-mail) it opens a short list to pick from, the one this touch used first.
 */
export function ReplyAction({
  channel,
  options,
  used,
  label,
  variant = "outline",
  gmail = false,
  defaultOpen,
}: {
  channel: InteractionChannel;
  options: readonly ContactAddress[];
  used: string | null;
  label: string;
  /** Outline when the person is waiting for an answer, ghost when it only opens the conversation. */
  variant?: "outline" | "ghost";
  /** The person has Gmail connected: an e-mail opens its compose window instead of the mail app. */
  gmail?: boolean;
  /** Preview and tests only. */
  defaultOpen?: boolean;
}) {
  const { t } = useLingui();
  const target = opensHere(channel, gmail) ? undefined : "_blank";
  const hrefOf = (option: ContactAddress) =>
    channel === "email" ? emailHref(option.value, gmail) : option.href;
  const only = options.length === 1 ? options[0] : undefined;
  if (only) {
    return (
      <Button
        variant={variant}
        size="sm"
        render={<a href={hrefOf(only)} target={target} rel="noopener noreferrer" />}
        title={addressText(channel, only.value)}
      >
        {label}
        <ArrowUpRight aria-hidden="true" />
      </Button>
    );
  }
  const heading =
    channel === "email"
      ? t`Which e-mail?`
      : channel === "linkedin"
        ? t`Which profile?`
        : t`Which number?`;
  return (
    <DropdownMenu modal={false} {...(defaultOpen ? { defaultOpen } : {})}>
      <DropdownMenuTrigger render={<Button variant={variant} size="sm" />}>
        {label}
        <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{heading}</DropdownMenuLabel>
          {options.map((option) => (
            <DropdownMenuItem
              key={option.value}
              render={<a href={hrefOf(option)} target={target} rel="noopener noreferrer" />}
              className="gap-2 py-1.5"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm tabular-nums">{addressText(channel, option.value)}</span>
                <span className="text-xs text-muted-foreground">
                  {[
                    option.label ?? (option.primary ? t`Main` : null),
                    option.value === used ? t`used in this conversation` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {option.value === used ? (
                <Check aria-hidden="true" className="text-muted-foreground" />
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
