// Saves the onboarding pictures into public/onboarding, one per step and language.
//
//   pnpm --filter @althius/web exec vite --port 5199 &
//   node apps/web/scripts/onboarding-guides/generate.mjs http://127.0.0.1:5199
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");

const base = process.argv[2] ?? "http://127.0.0.1:5199";
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/onboarding");
const steps = ["discovery", "accounts", "enrich", "senders", "sequence", "learn", "crm", "bots"];
const locales = ["pt-BR", "en"];

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const locale of locales) {
    for (const step of steps) {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 900 },
        deviceScaleFactor: 1.5,
        colorScheme: "light",
      });
      page.on("pageerror", (error) => console.log(`${step}/${locale} pageerror:`, error.message));
      await page.goto(
        `${base}/scripts/onboarding-guides/index.html?shot=${step}&locale=${locale}`,
        { waitUntil: "networkidle" },
      );
      await page.waitForSelector("#stage > *", { timeout: 20000 });
      await page.waitForTimeout(800);
      await page
        .locator("#stage")
        .screenshot({ path: path.join(out, `${step}.${locale}.jpg`), type: "jpeg", quality: 82 });
      await page.close();
    }
  }
} finally {
  await browser.close();
}
