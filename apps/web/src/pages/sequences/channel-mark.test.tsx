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

it("draws each channel in its own brand colors", () => {
  expect(mark("whatsapp")).toContain("#25D366");
  expect(mark("linkedin")).toContain("#0A66C2");
  const gmail = mark("email");
  for (const color of ["#4285F4", "#34A853", "#FBBC04", "#EA4335"]) {
    expect(gmail).toContain(color);
  }
});

it("draws the same scribble on every render", () => {
  for (const channel of SEQUENCE_CHANNELS) expect(mark(channel)).toBe(mark(channel));
});

it("keeps small marks to fewer strokes and adds pen passes when large", () => {
  for (const channel of SEQUENCE_CHANNELS) {
    const small = mark(channel).match(/<path/g)?.length ?? 0;
    const large = mark(channel, 64).match(/<path/g)?.length ?? 0;
    expect(large).toBeGreaterThan(small);
    expect(mark(channel, 64)).toContain('width="64"');
  }
});
