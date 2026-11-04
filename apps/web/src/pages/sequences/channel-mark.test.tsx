// @vitest-environment jsdom

import { SEQUENCE_CHANNELS } from "@althius/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ChannelMark } from "./channel-mark";

const mark = (channel: (typeof SEQUENCE_CHANNELS)[number]) =>
  renderToStaticMarkup(<ChannelMark channel={channel} />);

it("has a decorative mark for every channel, each different", () => {
  const marks = SEQUENCE_CHANNELS.map(mark);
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
