import { useEffect, useState } from "react";

function read(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  return value || fallback;
}

/**
 * A colour token as a plain colour string, for what cannot read CSS variables (a canvas). It follows the theme: when
 * the page switches between light and dark, the value is read again.
 */
export function useTokenColor(name: string, fallback = "#888888"): string {
  const [color, setColor] = useState(() => read(name, fallback));
  useEffect(() => {
    setColor(read(name, fallback));
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => setColor(read(name, fallback)));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "style"],
    });
    return () => observer.disconnect();
  }, [name, fallback]);
  return color;
}
