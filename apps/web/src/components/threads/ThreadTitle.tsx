// Copiado do OpenBot: packages/ui/src/features/conversation/threads/ThreadTitle.tsx (Solid -> React)
const NUMBERED_TITLE = /^(.*\S)( #\d+)$/;

export function ThreadTitle({ title, className }: { title: string; className: string }) {
  const numbered = NUMBERED_TITLE.exec(title);
  if (!numbered) {
    return (
      <span className={className} dir="auto">
        {title}
      </span>
    );
  }
  return (
    <span className={`${className} flex min-w-0`} data-numbered="">
      <span className="min-w-0 truncate" dir="auto">
        {numbered[1]}
      </span>
      <span className="shrink-0 tabular-nums">{numbered[2]}</span>
    </span>
  );
}
