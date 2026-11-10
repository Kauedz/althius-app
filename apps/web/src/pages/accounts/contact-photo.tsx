import type { Contact } from "@althius/contracts";
import {
  Button,
  buttonVariants,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Mail, Phone, ZoomIn } from "lucide-react";
import { useState } from "react";
import { linkOnChannel } from "../../lib/accounts/contact-links";
import { ContactAvatar } from "./contact-avatar";

type Person = Pick<
  Contact,
  "name" | "photo" | "role" | "accountName" | "email" | "phone" | "linkedinUrl"
>;

/** The picture as large as the screen allows, with who it is, so the face can be checked against the person. */
function PhotoDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const { t } = useLingui();
  const [failed, setFailed] = useState(false);
  const links = [
    { channel: "email", Icon: Mail, label: t`Email` },
    { channel: "phone", Icon: Phone, label: t`Phone` },
  ] as const;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-sm gap-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{person.name}</DialogTitle>
          <DialogDescription>
            {[person.role, person.accountName].filter(Boolean).join(" · ")}
          </DialogDescription>
        </DialogHeader>
        {person.photo && !failed ? (
          <img
            src={person.photo}
            alt={person.name}
            className="mx-auto max-h-[60vh] w-full rounded-2xl border border-border object-cover"
            onError={() => setFailed(true)}
          />
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {links.flatMap(({ channel, Icon, label }) => {
            const href = linkOnChannel(person, channel);
            return href
              ? [
                  <a
                    key={channel}
                    href={href}
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </a>,
                ]
              : [];
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A contact's picture. When there is one, it invites a click: it lifts under the pointer, shows a magnifier, and opens
 * the picture large. Without a picture it stays the initials, as there is nothing to see closer.
 */
export function ContactPhoto({ person }: { person: Person }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  if (!person.photo) return <ContactAvatar name={person.name} photo={person.photo} />;
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        aria-label={t`View photo of ${person.name}`}
        onClick={() => setOpen(true)}
        className="group/photo relative size-6 shrink-0 cursor-zoom-in rounded-full p-0 transition-transform hover:scale-110 hover:bg-transparent focus-visible:scale-110"
      >
        <ContactAvatar name={person.name} photo={person.photo} />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 grid place-items-center rounded-full bg-background/60 opacity-0 ring-2 ring-primary/60 transition-opacity group-hover/photo:opacity-100 group-focus-visible/photo:opacity-100"
        >
          <ZoomIn size={12} strokeWidth={2} />
        </span>
      </Button>
      {open ? <PhotoDialog person={person} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
