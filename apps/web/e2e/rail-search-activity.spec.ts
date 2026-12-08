import { expect, test } from "@playwright/test";
import { collapseSidebarToRail, completeOnboarding, signup } from "./helpers";

test("rail-only shell: search opens Cmd-K and the bell opens all activity", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signup(page, `rail-search-${Date.now()}@althius.test`, "password12", "Demo User");
  await completeOnboarding(page);
  await collapseSidebarToRail(page);

  // The rail keeps a "Show bots" expand button; no labelled section dividers.
  await expect(page.getByTestId("restore-bots-sidebar")).toHaveCount(1);
  await expect(page.getByTestId("bots-sidebar-edge")).toHaveCount(0);

  await page.getByTestId("rail-search-trigger").click();
  const palette = page.getByTestId("command-palette");
  await expect(palette).toBeVisible();
  await page.getByTestId("command-palette-search").fill("Si");
  await page.getByTestId("command-palette-action-module-signals").click();
  await expect(page).toHaveURL(/\/app\/sinais/);

  await page.getByTestId("rail-notices-trigger").click();
  await page.getByTestId("rail-notices-activity").click();
  await expect(page.getByTestId("activity-drawer")).toBeVisible();
  await expect(page.getByTestId("activity-drawer-search")).toBeVisible();
});
