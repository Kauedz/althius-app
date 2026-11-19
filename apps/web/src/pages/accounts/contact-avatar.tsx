import { useState } from "react";

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

/** A contact's picture from their profile, or their initials until one is found. Decorative: the name sits beside it. */
export function ContactAvatar({
  name,
  photo,
}: {
  name: string;
  photo?: string | null | undefined;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-muted text-[11px] font-medium text-muted-foreground">
      {photo && !failed ? (
        <img
          src={photo}
          alt=""
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
