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

it("draws each channel from its official artwork in its own brand colors", () => {
  expect(mark("whatsapp").toUpperCase()).toContain("#1FAF38");
  expect(mark("linkedin").toUpperCase()).toContain("#0A66C2");
  const gmail = mark("email").toUpperCase();
  for (const color of ["#3186FF", "#FC413D", "#FEC700", "#0EBC5F"]) {
    expect(gmail).toContain(color);
  }
  for (const channel of SEQUENCE_CHANNELS) expect(mark(channel)).not.toContain("__ID__");
});

it("draws the same scribble on every render", () => {
  for (const channel of SEQUENCE_CHANNELS) expect(mark(channel)).toBe(mark(channel));
});

it("keeps small marks light and adds pencil hatching when large", () => {
  for (const channel of SEQUENCE_CHANNELS) {
    expect(mark(channel)).toContain("<feDisplacementMap");
    expect(mark(channel)).not.toContain("<feColorMatrix");
    expect(mark(channel, 64)).toContain("<feColorMatrix");
    expect(mark(channel, 64)).toContain('width="64"');
  }
});
