import {
  celestialBodyForShape,
  DEFAULT_BOT_AVATAR_COLOR,
  LOGO_AVATAR_DRAWING,
  logoAvatarDot,
} from "@althius/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar.js";
import { LogoAvatar } from "./logo-avatar.js";

const dot = (html: string) => html.match(/<circle class="logo-avatar-dot"[^>]*>/)?.[0] ?? "";

describe("Orbe, the hand-drawn astronaut", () => {
  it("draws the traced astronaut in the foreground ink, with no plate, eyes or task cues", () => {
    const html = renderToString(<LogoAvatar activity="reading" label="Inbox is reading" />);
    expect(html).toContain('data-vector-body="true"');
    expect(html).toContain("text-foreground");
    expect(html).toContain(`d="${LOGO_AVATAR_DRAWING.md}"`);
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('fill-rule="evenodd"');
    for (const gone of ["<image", "<rect", "<ellipse", "Gradient", "<mask", "logo-avatar-task"])
      expect(html).not.toContain(gone);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Inbox is reading"');
  });

  it.each([
    [96, "lg"],
    [38, "md"],
    [20, "sm"],
  ] as const)("uses the tracing made for %spx", (size, tier) => {
    const html = renderToString(<LogoAvatar size={size} />);
    expect(html).toContain(`d="${LOGO_AVATAR_DRAWING[tier]}"`);
    expect(html).toContain(`data-tier="${tier}"`);
    expect(dot(html)).toContain(`r="${logoAvatarDot(size).r}"`);
  });

  it("gives the chief's dot the brand red with no saved colour or the default violet", () => {
    for (const html of [
      renderToString(<LogoAvatar identity="chief" />),
      renderToString(<LogoAvatar identity="chief" avatarValue={DEFAULT_BOT_AVATAR_COLOR} />),
      renderToString(<BotAvatar color="" identity="chief" avatarSet="althius" />),
    ]) {
      expect(dot(html)).toContain('fill="var(--primary)"');
      expect(html).not.toContain("data-color=");
    }
  });

  it("paints the dot in a saved colour, ringing only the pale ones", () => {
    const green = renderToString(<LogoAvatar identity="scout" avatarValue="#10B981" />);
    expect(dot(green)).toContain('fill="#10B981"');
    expect(dot(green)).toContain('stroke="none"');
    expect(green).toContain('data-color="#10B981"');
    for (const pale of ["#FFFFFF", "#EAB308"]) {
      const html = renderToString(<LogoAvatar identity="pale" avatarValue={pale} />);
      expect(dot(html)).toContain(`fill="${pale}"`);
      expect(dot(html)).toContain('stroke="currentColor"');
    }
  });

  it("shows a halo only while working or waiting", () => {
    for (const activity of ["idle", "error"] as const)
      expect(renderToString(<LogoAvatar activity={activity} />)).not.toContain("logo-avatar-halo");
    for (const activity of ["working", "writing", "waiting"] as const)
      expect(renderToString(<LogoAvatar activity={activity} />)).toContain("logo-avatar-halo");
  });

  it("maps activities onto the four motions", () => {
    const mode = (activity: "idle" | "computer" | "waiting" | "error") =>
      renderToString(<LogoAvatar activity={activity} />).match(/data-mode="([a-z]+)"/)?.[1];
    expect(mode("idle")).toBe("idle");
    expect(mode("computer")).toBe("working");
    expect(mode("waiting")).toBe("waiting");
    expect(mode("error")).toBe("error");
  });

  it.each([16, 20])("keeps %spx avatars still", (size) => {
    const html = renderToString(<LogoAvatar activity="writing" size={size} />);
    expect(html).toContain('data-motion="false"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("leaves an uploaded avatar intact", () => {
    const html = renderToString(
      <BotAvatar color="data:image/png;base64,abc" avatarSet="althius" />,
    );
    expect(html).toContain('src="data:image/png;base64,abc"');
    expect(html).not.toContain("althius-logo-avatar");
  });

  it("leaves a manually selected shape intact", () => {
    const html = renderToString(<BotAvatar color="#8B5CF6::shape_3" avatarSet="althius" />);
    expect(html).toContain(`data-body="${celestialBodyForShape(3)}"`);
    expect(html).not.toContain("althius-logo-avatar");
  });

  it("does not load arbitrary avatar URLs", () => {
    const html = renderToString(<LogoAvatar avatarValue="https://example.test/track.png" />);
    expect(html).not.toContain("example.test");
    expect(html).toContain('data-vector-body="true"');
    expect(html).not.toContain("<image");
  });
});
