import { BOT_AVATAR_COLORS, DEFAULT_BOT_AVATAR_COLOR, LOGO_AVATAR_DRAWING } from "@althius/core";
import { expect, test } from "@playwright/test";
import { captureScreenshot } from "./helpers";

test.use({ viewport: { width: 1260, height: 1000 } });

test("renders the astronaut in every requested pose in both themes", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const theme of ["dark", "light"]) {
    await page.goto(`/e2e/fixtures/logo-avatars.html?theme=${theme}`);
    await expect(page.getByRole("img", { name: "Official Althius logo" })).toBeVisible();
    const cards = page.getByRole("region", { name: "Requested expressions" });
    for (const label of ["Idle", "Reading", "Writing", "Thinking", "Computer use"]) {
      await expect(cards.getByRole("img", { name: label, exact: true })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
      false,
    );
    const smallAnimations = await page
      .locator('.althius-logo-avatar[data-motion="false"]')
      .evaluateAll((elements) =>
        elements.flatMap((element) =>
          element.getAnimations({ subtree: true }).map((animation) => animation.playState),
        ),
      );
    expect(smallAnimations).toEqual([]);
    await expect(page.locator(".althius-bot-avatar-picture img")).toBeVisible();
    await expect(page.locator(".althius-celestial").first()).toBeVisible();
    await captureScreenshot(page, testInfo, `logo-avatar-study-${theme}`);
  }
  expect(errors).toEqual([]);
});

test("resolves real public event shapes without pretending unknown work is thinking", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/logo-avatars.html");
  const replay = page
    .getByRole("region", { name: "Transitions and runtime events" })
    .locator("article")
    .last();
  const state = page.getByTestId("resolved-activity");
  for (const [label, expected] of [
    ["Start run", "working"],
    ["Thinking starts", "thinking"],
    ["Thinking ends", "working"],
    ["Read file", "reading"],
    ["Finish reading", "working"],
    ["Stream reply", "writing"],
    ["Use computer", "computer"],
    ["Ask for input", "waiting"],
    ["Resume run", "working"],
    ["Run fails", "error"],
    ["Restart", "working"],
    ["Interrupt", "idle"],
  ]) {
    await replay.getByRole("button", { name: label, exact: true }).click();
    await expect(state).toHaveText(expected!);
  }
});

test("idle floats, working pulses the dot, and reduced motion holds still", async ({ page }) => {
  await page.goto("/e2e/fixtures/logo-avatars.html");
  const idle = page.getByRole("img", { name: "Idle", exact: true });
  const reading = page.getByRole("img", { name: "Reading", exact: true });
  await expect(idle.locator(".logo-avatar-float")).toHaveCSS("animation-name", "logo-avatar-float");
  await expect(idle.locator(".logo-avatar-sway")).toHaveCSS("animation-name", "logo-avatar-sway");
  await expect(idle.locator(".logo-avatar-halo")).toHaveCount(0);
  await expect(reading.locator(".logo-avatar-float")).toHaveCSS(
    "animation-name",
    "logo-avatar-bob",
  );
  await expect(reading.locator(".logo-avatar-dot")).toHaveCSS(
    "animation-name",
    "logo-avatar-pulse",
  );
  await expect(reading.locator(".logo-avatar-halo")).toHaveCSS(
    "animation-name",
    "logo-avatar-halo",
  );
  const dot = reading.locator(".logo-avatar-dot");
  const first = await dot.evaluate((node) => getComputedStyle(node).transform);
  await page.waitForTimeout(400);
  expect(await dot.evaluate((node) => getComputedStyle(node).transform)).not.toEqual(first);
  const quiet = page.getByRole("region", { name: "Quiet states and custom avatars" });
  const [waiting, error] = [
    quiet.locator('.althius-logo-avatar[data-activity="waiting"]'),
    quiet.locator('.althius-logo-avatar[data-activity="error"]'),
  ];
  await expect(waiting.locator(".logo-avatar-dot")).toHaveCSS(
    "animation-name",
    "logo-avatar-pulse",
  );
  await expect(waiting.locator(".logo-avatar-float")).toHaveCSS("animation-name", "none");
  await expect(error.locator(".logo-avatar-ink")).toHaveCSS("opacity", "0.45");
  await expect(error.locator(".logo-avatar-dot")).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const animated = await page
    .locator(".althius-logo-avatar")
    .evaluateAll((elements) =>
      elements.flatMap((element) =>
        element.getAnimations({ subtree: true }).map((animation) => animation.playState),
      ),
    );
  expect(animated).toEqual([]);
  // A still working bot keeps a visible halo, so its state still reads.
  await expect(reading.locator(".logo-avatar-halo")).toHaveCSS("opacity", "0.28");
});

test("Orbe is vector-only, traced ink with one dot", async ({ page }) => {
  const requests: string[] = [];
  await page.route("**/*.png*", (route) => {
    if (route.request().url().includes("bot-avatar")) requests.push(route.request().url());
    return route.continue();
  });
  await page.goto("/e2e/fixtures/logo-avatars.html");
  const idle = page.getByRole("img", { name: "Idle", exact: true });
  await expect(idle).toHaveAttribute("data-vector-body", "true");
  await expect(idle.locator("image, rect, ellipse")).toHaveCount(0);
  await expect(idle.locator(".logo-avatar-ink")).toHaveAttribute("d", LOGO_AVATAR_DRAWING.lg);
  await expect(idle.locator(".logo-avatar-dot")).toHaveCount(1);
  expect(requests).toEqual([]);
});

const clocksOf = (avatars: Element[]) =>
  avatars.map((avatar) => {
    const style = getComputedStyle(avatar);
    return {
      move: style.getPropertyValue("--logo-move-duration"),
      movePhase: style.getPropertyValue("--logo-move-delay"),
      color: avatar.getAttribute("data-color"),
    };
  });

test("same-state bots keep independent clocks and survive parent rerenders", async ({ page }) => {
  await page.goto("/e2e/fixtures/logo-avatars.html");
  const fleet = page.getByTestId("same-state-bots").getByRole("img");
  await expect(fleet).toHaveCount(6);
  const clocks = await fleet.evaluateAll(clocksOf);
  expect(new Set(clocks.map((clock) => `${clock.move}:${clock.movePhase}`)).size).toBe(6);
  const first = fleet.first();
  await first.evaluate((avatar) => {
    (window as any).avatarRerenderProof = {
      animations: avatar.getAnimations({ subtree: true }),
      style: avatar.getAttribute("style"),
    };
  });
  await page
    .getByRole("button", { name: "Rerender preview" })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator("main")).toHaveAttribute("data-rerenders", "1");
  expect(
    await first.evaluate((avatar) => {
      const before = (window as any).avatarRerenderProof;
      const after = avatar.getAnimations({ subtree: true });
      return (
        before.style === avatar.getAttribute("style") &&
        after.length === before.animations.length &&
        after.every((animation, index) => animation === before.animations[index])
      );
    }),
  ).toBe(true);
  await page.reload();
  await expect(fleet).toHaveCount(6);
  expect(await fleet.evaluateAll(clocksOf)).toEqual(clocks);
});

test("activity changes keep the elapsed phase", async ({ page }) => {
  await page.goto("/e2e/fixtures/logo-avatars.html");
  const switcher = page
    .getByRole("region", { name: "Transitions and runtime events" })
    .locator("article")
    .first();
  const avatar = switcher.locator(".althius-logo-avatar[role=img]");
  await page.waitForTimeout(650);
  const elapsed = () =>
    avatar.evaluate((element) => {
      const animation = element.querySelector(".logo-avatar-dot")!.getAnimations()[0]!;
      return Number(animation.currentTime);
    });
  const before = await elapsed();
  for (const activity of ["Writing", "Thinking", "Computer use"]) {
    await switcher
      .getByRole("button", { name: activity, exact: true })
      .evaluate((button: HTMLButtonElement) => button.click());
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(300);
  expect(await elapsed()).toBeGreaterThan(before + 250);
  await expect(avatar).toHaveAttribute("data-activity", "computer");
});

test("one observer pauses offscreen avatars without a JavaScript animation clock", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const stats = { observers: 0, frames: 0, intervals: 0 };
    (window as any).avatarStats = stats;
    const NativeObserver = window.IntersectionObserver;
    window.IntersectionObserver = class extends NativeObserver {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super(callback, options);
        stats.observers++;
      }
    };
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      stats.frames++;
      return frame(callback);
    };
    const interval = window.setInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, delay?: number, ...args: any[]) => {
      stats.intervals++;
      return interval(handler, delay, ...args);
    }) as typeof window.setInterval;
  });
  await page.goto("/e2e/fixtures/logo-avatars.html");
  const avatar = page.getByRole("img", { name: "Inbox reading", exact: true });
  await expect(avatar).toHaveAttribute("data-paused", "false");
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => ({ ...(window as any).avatarStats }));
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({ ...(window as any).avatarStats }));
  expect(before.observers).toBe(1);
  expect(after).toEqual(before);
  await avatar.evaluate((element) => {
    element.closest("section")!.style.marginTop = "2200px";
  });
  await expect(avatar).toHaveAttribute("data-paused", "true");
  await expect(avatar.locator(".logo-avatar-dot")).toHaveCSS("animation-play-state", "paused");
  expect(
    await avatar.evaluate((element) =>
      element.getAnimations({ subtree: true }).every((track) => track.playState === "paused"),
    ),
  ).toBe(true);
  const time = await avatar.evaluate((element) =>
    Number(element.getAnimations({ subtree: true })[0]!.currentTime),
  );
  await page.waitForTimeout(350);
  const pausedTime = await avatar.evaluate((element) =>
    Number(element.getAnimations({ subtree: true })[0]!.currentTime),
  );
  expect(Math.abs(pausedTime - time)).toBeLessThan(2);
  await avatar.evaluate((element) => {
    element.closest("section")!.style.marginTop = "0";
  });
  await expect(avatar).toHaveAttribute("data-paused", "false");
});

test("seed colours colour the dot through rerenders and reloads at actual avatar sizes", async ({
  page,
}, testInfo) => {
  for (const theme of ["light", "dark"]) {
    await page.goto(`/e2e/fixtures/logo-avatars.html?seeded=1&count=18&theme=${theme}`);
    const avatars = page.getByTestId("seeded-fleet").locator(".althius-logo-avatar");
    await expect(avatars).toHaveCount(72);
    const dots = () =>
      avatars.evaluateAll((nodes) =>
        nodes.map((node) => node.querySelector(".logo-avatar-dot")!.getAttribute("fill")),
      );
    const before = await dots();
    // The default violet draws the brand red; every other seed paints its own colour.
    for (const fill of before)
      expect(
        fill === "var(--primary)" ||
          (BOT_AVATAR_COLORS.includes(fill!) && fill !== DEFAULT_BOT_AVATAR_COLOR),
      ).toBe(true);
    expect(new Set(before).size).toBeGreaterThan(1);
    for (let index = 0; index < 18; index++)
      expect(new Set(before.slice(index * 4, index * 4 + 4)).size).toBe(1);
    await page.getByRole("button", { name: "Rerender fleet" }).click();
    await expect(page.locator("main")).toHaveAttribute("data-renders", "1");
    expect(await dots()).toEqual(before);
    await page.reload();
    await expect(avatars).toHaveCount(72);
    expect(await dots()).toEqual(before);
    await captureScreenshot(page, testInfo, `seeded-avatar-colours-${theme}`);
  }
});
