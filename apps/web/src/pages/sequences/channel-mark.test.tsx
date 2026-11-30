// @vitest-environment jsdom

import { SEQUENCE_CHANNELS } from "@althius/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ChannelMark } from "./channel-mark";

const mark = (channel: (typeof SEQUENCE_CHANNELS)[number], size?: number) =>
  renderToStaticMarkup(<ChannelMark channel={channel} size={size} />);

it("has a decorative mark for every channel, each different", () => {
  const marks = SEQUENCE_CHANNELS.map((channel) => mark(channel));
  expect(new Set(marks).size).toBe(SEQUENCE_CHANNELS.length);
  for (const html of marks) expect(html).toContain('aria-hidden="true"');
});

it("draws every channel as a plain outline with no brand colour", () => {
  for (const channel of SEQUENCE_CHANNELS) {
    const html = mark(channel);
    expect(html).toContain(`data-channel="${channel}"`);
    expect(html).toContain("text-muted-foreground");
    for (const color of [
      "#4285F4",
      "#34A853",
      "#FBBC04",
      "#EA4335",
      "#0078D4",
      "#0A66C2",
      "#25D366",
    ]) {
      expect(html).not.toContain(color);
    }
  }
});

it("draws the same mark on every render and at the size asked", () => {
  for (const channel of SEQUENCE_CHANNELS) {
    expect(mark(channel)).toBe(mark(channel));
    expect(mark(channel, 64)).toContain("width:64px");
  }
});
