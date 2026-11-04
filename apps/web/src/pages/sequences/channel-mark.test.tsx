// @vitest-environment jsdom

import { SEQUENCE_CHANNELS } from "@rakazo/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ChannelMark } from "./channel-mark";

it("has a decorative mark for every channel, each different", () => {
  const marks = SEQUENCE_CHANNELS.map((channel) =>
    renderToStaticMarkup(<ChannelMark channel={channel} />),
  );
  expect(new Set(marks).size).toBe(SEQUENCE_CHANNELS.length);
  for (const mark of marks) expect(mark).toContain('aria-hidden="true"');
});
