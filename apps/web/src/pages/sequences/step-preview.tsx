import type { VariableData } from "@althius/contracts";
import { segmentSequenceText } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";
import {
  Check,
  CheckCheck,
  ChevronDown,
  Forward,
  Mail,
  Mic,
  MoreHorizontal,
  MoreVertical,
  Paperclip,
  Phone,
  Reply,
  Smile,
  Star,
  Trash2,
  Video,
} from "lucide-react";
import type { ReactNode } from "react";
import { ChannelMark } from "./channel-mark";
import { isPlainConnection, type StepDraft } from "./sequence-draft";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** A text with each variable filled and marked, and the ones that have no value marked as missing. */
function Filled({ text, data }: { text: string; data: VariableData }) {
  return (
    <>
      {segmentSequenceText(text, data).map((part, index) =>
        part.kind === "text" ? (
          <span key={`${index}-${part.text}`}>{part.text}</span>
        ) : (
          <mark
            key={`${index}-${part.text}`}
            data-kind={part.kind}
            className={
              part.kind === "value"
                ? "rounded-sm bg-primary/15 px-0.5 text-primary"
                : "rounded-sm bg-destructive/15 px-0.5 text-destructive"
            }
          >
            {part.text}
          </mark>
        ),
      )}
    </>
  );
}

function WhatsAppPreview({ contact, message }: { contact: string; message: ReactNode }) {
  const { t } = useLingui();

  return (
    <div
      data-channel="whatsapp"
      className="flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs"
    >
      {/* WhatsApp Header Bar */}
      <div className="flex items-center justify-between bg-[#008069] px-3.5 py-2.5 text-white dark:bg-[#202c33]">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-xs font-medium text-white shadow-xs"
          >
            {initials(contact)}
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium leading-tight text-white">{contact}</span>
            <span className="text-[11px] font-normal text-emerald-100 dark:text-emerald-400">
              {t`online`}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3.5 text-white/90">
          <Video className="size-4 shrink-0" aria-hidden="true" />
          <Phone className="size-4 shrink-0" aria-hidden="true" />
          <MoreVertical className="size-4 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {/* WhatsApp Chat Body */}
      <div className="relative flex min-h-[170px] flex-col justify-between bg-[#efeae2] p-3.5 dark:bg-[#0b141a] sm:p-4">
        {/* Subtle patterned wallpaper overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.035] dark:opacity-[0.05]"
          style={{
            backgroundImage: "radial-gradient(currentColor 0.75px, transparent 0.75px)",
            backgroundSize: "16px 16px",
          }}
        />

        {/* Date chip */}
        <div className="relative z-10 mb-3 flex justify-center">
          <span className="rounded-md bg-white/90 px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-neutral-600 uppercase shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] dark:bg-[#182229]/90 dark:text-neutral-300">
            {t`Hoje`}
          </span>
        </div>

        {/* Outgoing Message Bubble */}
        <div className="relative z-10 max-w-[85%] self-end rounded-2xl rounded-tr-xs bg-[#d9fdd3] px-3.5 py-2 text-[#111b21] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] dark:bg-[#005c4b] dark:text-[#e9edef] sm:max-w-[78%]">
          <div className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">
            {message}
          </div>
          <div className="mt-1 -mb-0.5 flex items-center justify-end gap-1 text-[11px] text-neutral-500 dark:text-neutral-300/80">
            <span>12:00</span>
            <CheckCheck className="size-3.5 text-[#53bdeb]" aria-hidden="true" />
          </div>
        </div>

        {/* WhatsApp Footer Input Bar (decorative) */}
        <div className="relative z-10 mt-3 -mx-3.5 -mb-3.5 flex items-center gap-2 border-t border-black/5 bg-[#f0f2f5] px-3 py-2 dark:border-white/5 dark:bg-[#202c33] sm:-mx-4 sm:-mb-4">
          <Smile
            className="size-5 shrink-0 text-neutral-500 dark:text-neutral-400"
            aria-hidden="true"
          />
          <Paperclip
            className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
            aria-hidden="true"
          />
          <div className="flex-1 rounded-lg bg-white px-3 py-1.5 text-xs text-neutral-400 dark:bg-[#2a3942] dark:text-neutral-500">
            {t`Mensagem`}
          </div>
          <Mic
            className="size-4.5 shrink-0 text-neutral-500 dark:text-neutral-400"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>
  );
}

function LinkedInPreview({
  step,
  data,
  sender,
  contact,
  message,
}: {
  step: StepDraft;
  data: VariableData;
  sender: string;
  contact: string;
  message: ReactNode;
}) {
  const { t } = useLingui();
  const isConnection = isPlainConnection(step) || step.linkedinKind === "connection_note";
  const headline = data.account?.name
    ? `${t`Especialista em`} ${data.account.name}`
    : t`Membro do LinkedIn`;

  if (isConnection) {
    return (
      <div
        data-channel="linkedin"
        className="flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs"
      >
        {/* Top LinkedIn Bar */}
        <div className="flex items-center justify-between border-b border-border/60 bg-[#f3f6f8] px-3.5 py-2 dark:bg-[#24292e]">
          <div className="flex items-center gap-2">
            <ChannelMark channel="linkedin" size={18} />
            <span className="text-xs font-medium text-[#0a66c2] dark:text-[#70b5f9]">{t`LinkedIn`}</span>
            <span className="text-xs text-muted-foreground">
              ·{" "}
              {step.linkedinKind === "connection_note" ? t`Convite com nota` : t`Pedido de conexão`}
            </span>
          </div>
          <span className="rounded-full border border-border/50 bg-background/80 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            {t`Pendente`}
          </span>
        </div>

        {/* Card Body */}
        <div className="flex flex-col gap-3.5 p-4 sm:p-5">
          {/* Sender profile header */}
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex size-12 shrink-0 items-center justify-center rounded-full border border-[#0a66c2]/20 bg-[#0a66c2]/10 text-sm font-medium text-[#0a66c2] dark:bg-[#0a66c2]/20 dark:text-[#70b5f9]"
            >
              {initials(sender)}
            </span>
            <div className="flex min-w-0 flex-col">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-sm font-medium text-foreground">{sender}</strong>
                <span className="text-xs font-normal text-muted-foreground">· 2º</span>
              </div>
              <span className="text-xs text-muted-foreground leading-snug">{headline}</span>
              <span className="mt-0.5 text-[11px] text-muted-foreground/80">
                {t`Com base no seu perfil e conexões`}
              </span>
            </div>
          </div>

          {/* Connection note or plain connection */}
          {step.linkedinKind === "connection_note" ? (
            <div className="rounded-xl border border-[#d0d7de] bg-[#f8fafd] p-3.5 text-xs text-foreground dark:border-[#444c56] dark:bg-[#23272d]">
              <div className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-[#0a66c2] dark:text-[#70b5f9]">
                <span>{t`Nota no convite:`}</span>
              </div>
              <div className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                {message}
              </div>
            </div>
          ) : (
            <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground italic">
              {message}
            </div>
          )}

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-2.5 border-t border-border/50 pt-2">
            <span className="select-none rounded-full border border-border px-4 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50">
              {t`Ignorar`}
            </span>
            <span className="flex select-none items-center gap-1 rounded-full bg-[#0a66c2] px-4 py-1 text-xs font-medium text-white shadow-xs transition-colors hover:bg-[#004182]">
              <Check className="size-3.5" aria-hidden="true" />
              {t`Aceitar`}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // LinkedIn Direct Message (Chat)
  return (
    <div
      data-channel="linkedin"
      className="flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs"
    >
      {/* LinkedIn Chat Header */}
      <div className="flex items-center justify-between border-b border-border bg-card px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
          >
            {initials(contact)}
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-medium text-foreground">{contact}</span>
            <span className="truncate text-[11px] text-muted-foreground">{headline}</span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-muted-foreground">
          <Star className="size-4 shrink-0" aria-hidden="true" />
          <MoreHorizontal className="size-4 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {/* LinkedIn Chat Body */}
      <div className="flex min-h-[150px] flex-col justify-between bg-muted/30 p-3.5 sm:p-4">
        {/* Date separator */}
        <div className="mb-3 flex justify-center">
          <span className="label-brand rounded bg-muted px-2 py-0.5">{t`Hoje`}</span>
        </div>

        {/* Message row */}
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[#0a66c2]/20 bg-[#0a66c2]/10 text-xs font-medium text-[#0a66c2] dark:bg-[#0a66c2]/20 dark:text-[#70b5f9]"
          >
            {initials(sender)}
          </span>
          <div className="flex max-w-[85%] min-w-0 flex-col">
            <div className="mb-1 flex items-baseline gap-2">
              <strong className="text-xs font-medium text-foreground">{sender}</strong>
              <span className="text-[11px] text-muted-foreground">12:00</span>
            </div>
            <div className="rounded-lg rounded-tl-none border border-border/70 bg-card p-3 text-[13px] leading-relaxed text-foreground shadow-2xs whitespace-pre-wrap break-words">
              {message}
            </div>
          </div>
        </div>

        {/* Decorative composer */}
        <div className="mt-3 -mx-3.5 -mb-3.5 flex items-center justify-between border-t border-border bg-card px-3 py-2 text-xs text-muted-foreground sm:-mx-4 sm:-mb-4">
          <span>{t`Escreva uma mensagem...`}</span>
          <div className="flex items-center gap-2">
            <Paperclip className="size-4" aria-hidden="true" />
            <Smile className="size-4" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
}

function EmailPreview({
  step,
  data,
  sender,
  contact,
  message,
}: {
  step: StepDraft;
  data: VariableData;
  sender: string;
  contact: string;
  message: ReactNode;
}) {
  const { t } = useLingui();
  const senderEmail = data.sender?.name
    ? `${data.sender.name.toLowerCase().replace(/\s+/g, ".")}@empresa.com`
    : "voce@empresa.com";

  return (
    <div
      data-channel="email"
      className="flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs"
    >
      {/* Email Toolbar Header */}
      <div className="flex items-center justify-between border-b border-border/70 bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-md border border-border/80 bg-background px-2 py-0.5 font-medium text-foreground shadow-2xs">
            <Mail className="size-3.5 text-primary" aria-hidden="true" />
            <span>{t`Caixa de entrada`}</span>
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-muted-foreground">
          <Star className="size-3.5 transition-colors hover:text-foreground" aria-hidden="true" />
          <Reply className="size-3.5 transition-colors hover:text-foreground" aria-hidden="true" />
          <Forward
            className="size-3.5 transition-colors hover:text-foreground"
            aria-hidden="true"
          />
          <Trash2 className="size-3.5 transition-colors hover:text-foreground" aria-hidden="true" />
        </div>
      </div>

      {/* Email Subject Line */}
      <div className="border-b border-border/50 px-4 py-3">
        <h3 className="text-base font-medium tracking-tight text-foreground sm:text-lg">
          {step.subject.trim() ? (
            <Filled text={step.subject} data={data} />
          ) : (
            <span data-empty="true" className="italic text-muted-foreground">
              {t`Subject`}
            </span>
          )}
        </h3>
      </div>

      {/* Sender & Recipient Metadata */}
      <div className="flex items-start justify-between gap-3 border-b border-border/40 bg-muted/20 px-4 py-3 text-xs">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-primary/10 text-xs font-medium text-primary"
          >
            {initials(sender)}
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="text-[13px] font-medium text-foreground">{sender}</strong>
              <span className="text-[11px] text-muted-foreground">&lt;{senderEmail}&gt;</span>
            </div>
            <div className="flex items-center gap-1 text-[11.5px] text-muted-foreground">
              <span>{t`para`}</span>
              <span className="font-medium text-foreground">{contact}</span>
              {data.contact?.email ? <span>&lt;{data.contact.email}&gt;</span> : null}
              <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            </div>
          </div>
        </div>
        <span className="mt-0.5 shrink-0 text-[11px] text-muted-foreground">{t`Hoje, 10:42`}</span>
      </div>

      {/* Email Reading Body */}
      <div className="bg-card p-5 text-[13.5px] leading-relaxed font-sans text-foreground whitespace-pre-wrap break-words sm:p-6">
        {message}
      </div>

      {/* Subtle Email Signature Block */}
      <div className="border-t border-border/40 bg-muted/10 px-5 py-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{sender}</span>
        {data.account?.name ? <span className="ml-1.5">· {data.account.name}</span> : null}
      </div>
    </div>
  );
}

/**
 * How a step arrives, drawn for its channel with the contact, the account and the sender filled in: an e-mail, a
 * WhatsApp chat or a LinkedIn message. Variables with a value are marked, and the ones without are marked as missing.
 */
export function StepPreview({ step, data }: { step: StepDraft; data: VariableData }) {
  const { t } = useLingui();
  const contact = data.contact?.name?.trim() || t`Contact`;
  const sender = data.sender?.name?.trim() || t`You`;
  const message: ReactNode = step.body.trim() ? (
    <Filled text={step.body} data={data} />
  ) : (
    <span data-empty="true" className="italic text-muted-foreground">
      {step.channel === "linkedin" && step.linkedinKind === "connection"
        ? t`Connection request`
        : t`Message`}
    </span>
  );

  return (
    <section aria-label={t`How it arrives`} className="text-sm">
      {step.channel === "email" ? (
        <EmailPreview step={step} data={data} sender={sender} contact={contact} message={message} />
      ) : null}
      {step.channel === "whatsapp" ? <WhatsAppPreview contact={contact} message={message} /> : null}
      {step.channel === "linkedin" ? (
        <LinkedInPreview
          step={step}
          data={data}
          sender={sender}
          contact={contact}
          message={message}
        />
      ) : null}
    </section>
  );
}
