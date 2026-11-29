/** The small dot that marks a node, in the colour of the text it sits in: a solid centre inside a soft ring. */
export function GraphMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
      <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeOpacity="0.3" />
      <circle cx="6" cy="6" r="2.8" fill="currentColor" />
    </svg>
  );
}
