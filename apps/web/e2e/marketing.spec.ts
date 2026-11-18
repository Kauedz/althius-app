import { expect, test } from "@playwright/test";
import { completeOnboarding, signup } from "./helpers";

test("marketing module stays hidden by default and renders Calendar, Campaigns, and Engagement tabs when enabled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const stamp = Date.now();
  await signup(page, `marketing-${stamp}@althius.test`, "password12", "Marketing QA");
  await completeOnboarding(page);

  await expect(page.getByRole("link", { name: "Marketing", exact: true })).toHaveCount(0);

  await page.route("**/rpc/bootstrap", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      json?: { me?: Record<string, unknown> };
    };
    if (body.json?.me) {
      body.json.me.marketingFlags = {
        marketingPostsEnabled: true,
        marketingPostPublishingEnabled: false,
        marketingAdsDashboardEnabled: true,
        instagramEngagementEnabled: true,
        instagramEngagementLikesEnabled: false,
      };
    }
    await route.fulfill({ response, json: body });
  });

  await page.route("**/rpc/marketing/**", async (route) => {
    const url = route.request().url();
    if (url.endsWith("/status")) {
      return route.fulfill({
        json: {
          json: {
            flags: {
              marketingPostsEnabled: true,
              marketingPostPublishingEnabled: false,
              marketingAdsDashboardEnabled: true,
              instagramEngagementEnabled: true,
              instagramEngagementLikesEnabled: false,
            },
            connections: {
              instagram: "disconnected",
              linkedin: "disconnected",
              ads: "disconnected",
            },
          },
        },
      });
    }
    if (url.endsWith("/channels/list")) return route.fulfill({ json: { json: [] } });
    if (url.endsWith("/posts/list")) return route.fulfill({ json: { json: [] } });
    if (url.endsWith("/ads/overview")) {
      return route.fulfill({
        json: {
          json: {
            period: { from: "2027-01-01", to: "2027-01-30", todayExcluded: true },
            connectionState: "disconnected",
            accounts: [],
            totalsByCurrency: [],
            campaigns: [],
            daily: [],
          },
        },
      });
    }
    if (url.endsWith("/engagement/summary")) {
      return route.fulfill({
        json: {
          json: {
            matchedCompaniesCount: 0,
            totalEngagements: 0,
            unmatchedCount: 0,
            matched: [],
          },
        },
      });
    }
    if (url.endsWith("/engagement/unmatched/list")) {
      return route.fulfill({ json: { json: [] } });
    }
    return route.continue();
  });

  await page.goto("/app/marketing");
  await expect(page.getByRole("tab", { name: "Calendar", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Campaigns", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Engagement", exact: true })).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  await page.getByRole("tab", { name: "Campaigns", exact: true }).click();
  await expect(
    page.getByText("Connect Meta Ads, Google Ads, or LinkedIn Ads to inspect metrics.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("No campaign metrics recorded in this period.", { exact: true }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Engagement", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Companies that engaged on Instagram", exact: true }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
