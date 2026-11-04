import { expect, test } from "@playwright/test";
import type { LogoAvatarActivity } from "../../../packages/core/src/logo-avatar-activity";
import type { LogoAvatarFrame } from "../../../packages/core/src/logo-avatar-motion";
import { logoAvatarDelay, logoAvatarFrame } from "../../../packages/core/src/logo-avatar-motion";
import { logoAvatarTraits } from "../../../packages/core/src/logo-avatar-traits";

const identities = ["inbox-01", "scout-02", "studio-03", "atlas-04", "ledger-05", "muse-06"];
const activities = ["idle", "reading", "writing", "waiting", "error"] as const;
test.use({ viewport: { width: 1260, height: 1120 } });

for (const activity of activities)
  test(`${activity} CSS matches the shared native sampler across seeded phases and themes`, async ({
    page,
  }, testInfo) => {
    let checks = 0,
      maxError = 0;
    for (const theme of ["dark", "light"])
      for (const reduced of [false, true]) {
        await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
        await page.goto(
          `/e2e/fixtures/logo-avatars.html?compare=1&same=${activity}&theme=${theme}`,
        );
        await page.getByRole("heading", { level: 1 }).waitFor();
        await page.waitForTimeout(220);
        const cards = page
          .getByRole("region", { name: "Avatar size comparison" })
          .locator("article");
        await expect(cards).toHaveCount(6);
        for (let index = 0; index < identities.length; index++) {
          const avatar = cards.nth(index).locator('.althius-logo-avatar[width="104"]');
          await expect(avatar).toHaveAttribute("data-activity", activity);
          const color = await avatar.getAttribute("data-color");
          const traits = logoAvatarTraits(identities[index]!, color);
          const period = traits.periods[activity];
          const delay = logoAvatarDelay(activity, traits);
          const wrap = (time: number) => ((time % 24000) + 24000) % 24000;
          const times = reduced
            ? [0, 23999]
            : [
                ...new Set([
                  0,
                  31,
                  235,
                  777,
                  1111,
                  1731,
                  4013,
                  7117,
                  11589,
                  23999,
                  ...[0, 0.1, 0.125, 0.2, 0.25, 0.3, 0.375, 0.5, 0.6, 0.75, 0.875, 0.9, 1].map(
                    (f) => wrap(delay + f * period),
                  ),
                ]),
              ];
          const actual = await avatar.evaluate(
            (node, input) => {
              const tracks = node
                .getAnimations({ subtree: true })
                .filter((track) => track.effect?.getTiming().iterations === Infinity);
              tracks.forEach((track) => {
                track.pause();
              });
              const matrix = (selector: string) => {
                const element = node.querySelector(selector);
                return new DOMMatrix(element ? getComputedStyle(element).transform : "none");
              };
              const opacity = (selector: string, fallback: number) => {
                const element = node.querySelector(selector);
                return element ? Number(getComputedStyle(element).opacity) : fallback;
              };
              return input.times.map((time) => {
                tracks.forEach((track) => {
                  track.currentTime = time;
                });
                const float = matrix(".logo-avatar-float"),
                  sway = matrix(".logo-avatar-sway"),
                  dot = matrix(".logo-avatar-dot"),
                  halo = matrix(".logo-avatar-halo");
                const frame: Record<string, number> = {
                  x: float.e + sway.e,
                  y: float.f + sway.f,
                  rotate: (Math.atan2(sway.b, sway.a) * 180) / Math.PI,
                  dotScale: dot.a,
                  ink: opacity(".logo-avatar-ink", 1),
                };
                // Idle and error draw no halo at all.
                if (node.querySelector(".logo-avatar-halo")) {
                  frame.haloScale = halo.a;
                  frame.haloOpacity = opacity(".logo-avatar-halo", 0);
                }
                return { time, frame };
              });
            },
            { times },
          );
          for (const row of actual) {
            const expected = logoAvatarFrame(
              activity as LogoAvatarActivity,
              traits,
              row.time,
              reduced,
            );
            for (const [key, value] of Object.entries(row.frame)) {
              const error = Math.abs(value - expected[key as keyof LogoAvatarFrame]);
              checks++;
              maxError = Math.max(maxError, error);
              expect(
                error,
                `${activity}/${theme}/${identities[index]}/${reduced ? "reduced" : "motion"}/${row.time}/${key}`,
              ).toBeLessThan(0.001);
            }
          }
        }
      }
    await testInfo.attach("shared-motion-conformance", {
      body: JSON.stringify({ checks, maxError }),
      contentType: "application/json",
    });
  });
