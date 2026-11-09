/**
 * A dot drawn by hand: a wobbly filled circle with a second loop scribbled around it, in the colour of the text it
 * sits in. Each place passes its own seed so no two dots are turned the same way.
 */
export function ScribbleDot({ className, seed = "" }: { className?: string; seed?: string }) {
  let turn = 0;
  for (const char of seed) turn = (turn * 31 + char.charCodeAt(0)) % 360;
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden="true"
      className={className}
      style={{ transform: `rotate(${turn}deg)` }}
    >
      <path
        d="M7.1 2.4c2.6-.1 4.6 1.9 4.5 4.5-.1 2.6-2 4.6-4.6 4.5-2.6-.1-4.4-2-4.4-4.6 0-2.5 1.9-4.3 4.5-4.4Z"
        fill="currentColor"
      />
      <path
        d="M7.3 1.1c3.2.1 5.7 2.5 5.7 5.8 0 3.2-2.5 5.9-5.9 6-3.4.1-6-2.4-6.1-5.7C.9 3.9 3.6 1.2 7.3 1.1Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeDasharray="14 2.4 9 1.6"
      />
    </svg>
  );
}
