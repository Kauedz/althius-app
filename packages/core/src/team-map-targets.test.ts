import { describe, expect, it } from "vitest";
import {
  everyoneChief,
  isTeamMapStopCommand,
  mapDelivery,
  mapMessageTargets,
  sentToSummary,
  type TeamMapComposerBot,
  type TeamMapComposerTeam,
} from "./team-map-targets.js";

const teams: TeamMapComposerTeam[] = [
  { key: "sales", name: "Vendas B2B" },
  { key: "ops", name: "Ops" },
];

const bots: TeamMapComposerBot[] = [
  { id: "chief-1", name: "Chief", chiefOfStaff: true },
  { id: "bot-a", name: "Ana", section: "sales" },
  { id: "bot-ab", name: "Ana Beatriz", section: "sales" },
  { id: "bot-ac", name: "João Silva", section: "ops" },
  { id: "bot-hid", name: "Secret", section: "ops", hidden: true },
];

describe("team-map-targets", () => {
  it("matches longest bot and team names with spaces/accents, disambiguates @a vs @ab, and excludes hidden bots", () => {
    const res = mapMessageTargets(
      "@Ana Beatriz e @João Silva conversem com (@Vendas B2B) e @ghost",
      bots,
      teams,
    );
    expect(res.botIds).toEqual(["bot-ab", "bot-ac", "bot-a"]);
    expect(res.unknown).toEqual(["ghost"]);
    expect(res.words).toBe("e conversem com () e @ghost");
  });

  it("does not match prefixes inside longer words or URL paths", () => {
    const shortBots: TeamMapComposerBot[] = [
      { id: "1", name: "a" },
      { id: "2", name: "ab" },
    ];
    const r1 = mapMessageTargets("ping @ab and https://example.com/@a", shortBots, []);
    expect(r1.botIds).toEqual(["2"]);
    expect(r1.unknown).toEqual([]);

    const r2 = mapMessageTargets("@alpha check", shortBots, []);
    expect(r2.botIds).toEqual([]);
    expect(r2.unknown).toEqual(["alpha"]);
  });

  it("deduplicates repeated @everyone and routes to Chief + directly named bots (E5)", () => {
    const targets = mapMessageTargets(
      "@everyone @João Silva @everyone pare de esperar",
      bots,
      teams,
    );
    expect(targets.botIds).toEqual(["chief-1", "bot-a", "bot-ab", "bot-ac"]);

    const delivery = mapDelivery(targets, bots, false);
    expect(delivery.chief?.id).toBe("chief-1");
    expect(delivery.botIds).toEqual(["chief-1", "bot-ac"]);
  });

  it("delivers @everyone stop command to all visible bots", () => {
    const targets = mapMessageTargets("@everyone pare!", bots, teams);
    expect(isTeamMapStopCommand(targets.words)).toBe(true);
    expect(isTeamMapStopCommand("stop")).toBe(true);
    expect(isTeamMapStopCommand("continue working")).toBe(false);

    const delivery = mapDelivery(targets, bots, isTeamMapStopCommand(targets.words));
    expect(delivery.chief).toBeUndefined();
    expect(delivery.botIds).toEqual(["chief-1", "bot-a", "bot-ab", "bot-ac"]);
    expect(delivery.text).toBe("pare!");
  });

  it("delivers @everyone to all visible bots when no Chief exists", () => {
    const noChief = bots.filter((b) => !b.chiefOfStaff);
    expect(everyoneChief(noChief)).toBeUndefined();
    const targets = mapMessageTargets("@everyone status?", noChief, teams);
    const delivery = mapDelivery(targets, noChief, false);
    expect(delivery.botIds).toEqual(["bot-a", "bot-ab", "bot-ac"]);
  });

  it("formats recipient preview summary concisely", () => {
    expect(sentToSummary(["Maya", "Theo", "Lucas"])).toEqual({
      names: ["Maya", "Theo", "Lucas"],
      more: 0,
    });
    expect(sentToSummary(["Maya", "Theo", "Lucas", "Aria"])).toEqual({
      names: ["Maya", "Theo"],
      more: 2,
    });
  });
});
