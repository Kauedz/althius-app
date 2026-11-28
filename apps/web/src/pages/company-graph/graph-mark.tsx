/** The small diamond that marks a node, in the colour of the text it sits in. */
export function GraphMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
      <path
        d="M6 1.2 10.8 6 6 10.8 1.2 6Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
