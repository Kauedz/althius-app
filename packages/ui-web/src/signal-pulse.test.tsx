import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignalPulse } from "./signal-pulse.js";

const ringsOf = (html: string) => (html.match(/signal-pulse-ring/g) ?? []).length;

describe("SignalPulse", () => {
  it("emits 3 rings for hot, 2 for warm, 1 for cold", () => {
    expect(ringsOf(renderToString(<SignalPulse temperature="hot" />))).toBe(3);
    expect(ringsOf(renderToString(<SignalPulse temperature="warm" />))).toBe(2);
    expect(ringsOf(renderToString(<SignalPulse temperature="cold" />))).toBe(1);
  });

  it("is hot by default", () => {
    const html = renderToString(<SignalPulse />);
    expect(html).toContain('data-temperature="hot"');
    expect(ringsOf(html)).toBe(3);
  });

  it("colours each temperature from the tokens, never a hardcoded hex", () => {
    expect(renderToString(<SignalPulse temperature="hot" />)).toContain("text-primary");
    expect(renderToString(<SignalPulse temperature="warm" />)).toContain("text-brand-warm");
    expect(renderToString(<SignalPulse temperature="cold" />)).toContain("text-muted-foreground");
  });

  it("sizes the pulse and the dot to the mock (20px/8px, 16px/7px, 34px/11px)", () => {
    expect(renderToString(<SignalPulse size={20} />)).toContain("width:20px;height:20px");
    expect(renderToString(<SignalPulse size={20} />)).toContain("width:8px;height:8px");
    expect(renderToString(<SignalPulse size={16} />)).toContain("width:16px;height:16px");
    expect(renderToString(<SignalPulse size={16} />)).toContain("width:7px;height:7px");
    expect(renderToString(<SignalPulse size={34} />)).toContain("width:34px;height:34px");
    expect(renderToString(<SignalPulse size={34} />)).toContain("width:11px;height:11px");
  });

  it("fills its parent without a size, so a spinner slot can size it", () => {
    const html = renderToString(<SignalPulse className="size-full" />);
    expect(html).toContain("size-full");
    // The outer span carries no pixel size; only the dot sizes itself relatively.
    expect(html.match(/<span[^>]*>/)?.[0]).not.toContain("style=");
  });

  it("is an image with a label and decorative without one", () => {
    expect(renderToString(<SignalPulse label="Hot, 3 signals" />)).toContain(
      'role="img" aria-label="Hot, 3 signals"',
    );
    expect(renderToString(<SignalPulse />)).toContain('aria-hidden="true"');
  });
});
