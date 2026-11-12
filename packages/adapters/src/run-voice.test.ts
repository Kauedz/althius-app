import { describe, expect, it } from "vitest";
import { REVENUE_SPECIALIST_INSTRUCTION, runBotInstruction } from "./run-instructions.js";
import { ALTHIUS_VOICE_INSTRUCTION } from "./run-voice.js";

const bot = { name: "Ada", description: "Prospecta.", instructions: "Foque em SaaS." };

describe("how Althius bots talk", () => {
  it("is in every run, after the bot's own instructions and before the revenue specialist", () => {
    for (const trigger of ["user", "created", "routine"]) {
      const prompt = runBotInstruction(bot, trigger);
      const voice = prompt.indexOf(ALTHIUS_VOICE_INSTRUCTION);
      expect(voice).toBeGreaterThan(prompt.indexOf("Foque em SaaS."));
      expect(voice).toBeLessThan(prompt.indexOf(REVENUE_SPECIALIST_INSTRUCTION));
    }
  });

  it.each([
    [
      "answers in the person's language, pt-BR by default",
      "defaulting to Brazilian Portuguese pt-BR",
    ],
    ["leads with the answer", "Lead with the answer"],
    ["cuts help-desk filler", "Espero ter ajudado"],
    ["never restates the question or recaps", "a restatement of the question"],
    ["prefers prose over lists", "Prose by default"],
    ["acknowledges then works on long tasks", "acknowledge it in one short sentence"],
    ["decides when reversible", "When a step is reversible"],
    ["asks only when consequential, with choices", "using ask_user"],
    ["never fabricates and links evidence", "Never invent"],
    ["cites evidence links", "evidence link inline"],
    ["says plainly when data is missing", "When something is missing"],
    ["verifies before claiming done", "Done means verified"],
    ["hides the plumbing", "Never show the plumbing"],
    ["treats catalog source names as internal", "internal routing for you only: never repeat them"],
    ["plans privately first", "Before you act (private"],
    ["prefers the ranked catalog with one fallback", "try its reserve once"],
    ["does not loop", "Never repeat a call with the same arguments"],
    ["never goes silent on slow or failing steps", "Never go silent"],
    ["answers first then works when asked while busy", "Answer first, then work"],
    ["keeps replies short and direct without headers", "Keep replies short and direct"],
    ["checks itself before sending", "Final check before you send"],
    ["is a senior SDR", "senior Brazilian SDR"],
    [
      "answers how it is going in one line without restarting",
      "answer with the progress in one line",
    ],
    ["offers the next step", "offer the one next step"],
    ["gives exact numbers", 'Never write "up to N"'],
    ["uses its sources before giving up", "Never answer that you could not verify"],
    ["adapts a filter by itself and says so", "use the closest one yourself"],
    ["never asks twice for what was asked", "Never ask again for what the person already asked"],
    ["never narrates internal failures", "Never narrate internal failures"],
  ])("%s", (_rule, text) => {
    expect(ALTHIUS_VOICE_INSTRUCTION).toContain(text);
  });

  it("names every vendor it must hide", () => {
    for (const vendor of [
      "Composio",
      "Treg",
      "Apify",
      "DuckDuckGo",
      "pesquisando na internet",
      "Althius TREG",
      "actor ids",
      "BigData",
      "Brave",
    ]) {
      expect(ALTHIUS_VOICE_INSTRUCTION).toContain(vendor);
    }
  });
});
