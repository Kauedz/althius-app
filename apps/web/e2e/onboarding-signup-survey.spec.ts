import { expect, test } from "@playwright/test";
import { captureScreenshot, chooseOption, completeOnboarding, signup } from "./helpers";

test("new users answer the signup survey before their first chat", async ({ page }, testInfo) => {
  // Local and CI servers do not bill, so stand in for a billing deployment's flag.
  // NOTE (round 3): response.json() throws "Response has been disposed" here on
  // the VPS in every run (verify1, verify2, verify3); fetching the same URL
  // through page.request fails identically, so the cause is not the fetch path.
  // Left as-is pending a probe; do not "fix" by switching fetch strategies.
  await page.route("**/rpc/me", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { json: Record<string, unknown> };
    await route.fulfill({ response, json: { json: { ...body.json, needsSignupSurvey: true } } });
  });
  const submitted: unknown[] = [];
  await page.route("**/rpc/onboarding/signupSurvey", async (route) => {
    submitted.push((route.request().postDataJSON() as { json: unknown }).json);
    await route.fulfill({ json: { json: { ok: true } } });
  });

  await signup(page, `survey-${Date.now()}@althius.test`, "password12", "Survey");

  await expect(page.getByRole("heading", { name: "Welcome to Althius" })).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding\/survey$/);
  await expect(page.getByRole("combobox", { name: "How big is your team?" })).toHaveCount(0);
  await captureScreenshot(page, testInfo, "01-signup-survey");

  await page.getByRole("button", { name: "Both", exact: true }).click();
  await chooseOption(page.getByRole("combobox", { name: "How big is your team?" }), "11–50");
  await page.getByLabel("How did you hear about us?").fill("A friend");
  await page
    .getByLabel("What do you most want Althius to help with?")
    .fill("  Keep my inbox at zero ");
  await captureScreenshot(page, testInfo, "02-signup-survey-filled");

  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // The survey is followed by the business step, not a straight landing in the app.
  await completeOnboarding(page);
  await expect(page).toHaveURL(/\/app\//);
  expect(submitted).toEqual([
    { reason: "Keep my inbox at zero", use: "both", teamSize: "11-50", source: "A friend" },
  ]);
});
