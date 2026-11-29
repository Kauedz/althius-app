// @vitest-environment jsdom

import { SEQUENCE_CHANNELS } from "@althius/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import { ChannelMark } from "./channel-mark";

const mark = (channel: (typeof SEQUENCE_CHANNELS)[number], size?: number) =>
  renderToStaticMarkup(<ChannelMark channel={channel} size={size} />);

it("has a decorative mark for every channel, each different", () => {
  const marks = SEQUENCE_CHANNELS.map((channel) => mark(channel));
  expect(new Set(marks).size).toBe(SEQUENCE_CHANNELS.length);
  for (const html of marks) expect(html).toContain('aria-hidden="true"');
});

it("gives e-mail a plain envelope with no brand, since it goes out from Gmail or Outlook", () => {
  const email = mark("email");
  expect(email).toContain('data-channel="email"');
  for (const color of ["#4285F4", "#34A853", "#FBBC04", "#EA4335", "#0078D4"]) {
    expect(email).not.toContain(color);
  }
});

it("draws LinkedIn and WhatsApp with the same component as their connectors", () => {
  const inner = (html: string) => html.slice(html.indexOf(">") + 1, html.lastIndexOf("</span>"));
  const strip = (html: string) => html.replace(/id="[^"]*"|url\(#[^)]*\)/g, "");
  for (const [channel, name] of [
    ["linkedin", "LinkedIn"],
    ["whatsapp", "WhatsApp"],
  ] as const) {
    const connector = renderToStaticMarkup(<ConnectorMark name={name} slug={channel} size={20} />);
    expect(strip(inner(mark(channel, 20))), channel).toBe(strip(connector));
  }
});

it("draws the same mark on every render and at the size asked", () => {
  for (const channel of SEQUENCE_CHANNELS) {
    expect(mark(channel)).toBe(mark(channel));
    expect(mark(channel, 64)).toContain("width:64px");
  }
});
