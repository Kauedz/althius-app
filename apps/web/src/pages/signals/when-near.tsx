import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

/**
 * Holds the place of something heavy and mounts it once it is about to be seen, and keeps it mounted after. The
 * signals page has a shelf per family; only the ones near the screen are drawn. Where the browser cannot tell
 * (no IntersectionObserver), the content mounts at once.
 */
export function WhenNear({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const place = ref.current;
    if (near || !place) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px" },
    );
    observer.observe(place);
    return () => observer.disconnect();
  }, [near]);

  return near ? children : <div ref={ref} aria-hidden="true" className="min-h-[26rem]" />;
}
