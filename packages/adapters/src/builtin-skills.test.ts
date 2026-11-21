import { BUILTIN_TOOL_NAMES } from "@althius/contracts";
import { parseSkillMd } from "@althius/core";
import { describe, expect, it } from "vitest";
import { BUILTIN_AGENT_SKILLS } from "./builtin-skills.js";

describe("BUILTIN_AGENT_SKILLS", () => {
  it("marks developer skills with audience developer", () => {
    const interrogate = BUILTIN_AGENT_SKILLS.find((s) => s.name === "Interrogate");
    expect(interrogate).toBeDefined();
    expect(interrogate?.audience).toBe("developer");
  });

  it("leaves standard sales and workspace skills without developer audience", () => {
    const salesSkills = [
      "Go-to-market",
      "Account research",
      "Call prep",
      "Objection handling",
      "Memory upkeep",
      "Follow-up",
      "Proposta comercial",
      "Ata de reunião",
      "Previsão de pipeline",
      "Post de Instagram",
      "Post de LinkedIn",
      "Calendário editorial",
      "Analisar campanhas",
      "Planilha rápida",
      "Tarefas e lembretes",
      "PDF",
      "Documentos Word",
      "Planilhas",
      "Converter planilhas",
      "Criar imagem",
      "Criar site",
      "E-mail frio",
      "Battlecard de concorrente",
      "Estudo de caso",
      "Briefing de campanha",
    ];
    for (const name of salesSkills) {
      const skill = BUILTIN_AGENT_SKILLS.find((s) => s.name === name);
      expect(skill, name).toBeDefined();
      expect(skill?.audience, name).toBeUndefined();
    }
  });

  it("keeps skill metadata valid, uniquely named, and aligned with built-in tools", () => {
    const names = BUILTIN_AGENT_SKILLS.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);

    const expectedBuiltinTools = [
      "generate_image",
      "ask_user",
      "schedule_create",
      "schedule_list",
      "scratchpad_add",
      "scratchpad_list",
      "scratchpad_update",
      "scratchpad_complete",
      "task_catalog",
      "read_file",
      "attach_file",
      "account_list",
      "contact_list",
      "content_calendar_list",
      "content_post_propose",
      "content_post_update",
      "ads_overview",
      "ads_sync_now",
      "data_load",
      "data_describe",
      "data_sql",
      "data_show",
      "data_export",
      "create_spreadsheet",
      "publish_page",
      "unpublish_page",
      "web_search",
      "web_fetch",
      "interaction_add",
    ];
    for (const toolName of expectedBuiltinTools) {
      expect(BUILTIN_TOOL_NAMES).toContain(toolName);
    }

    for (const skill of BUILTIN_AGENT_SKILLS) {
      expect(skill.name.length).toBeGreaterThan(0);
      expect(skill.name.length).toBeLessThanOrEqual(80);
      expect(skill.description.length).toBeGreaterThan(0);
      expect(skill.description.length).toBeLessThanOrEqual(72);
      const parsed = parseSkillMd(skill.content);
      expect("error" in parsed, skill.name).toBe(false);
      if (!("error" in parsed)) {
        expect(parsed.body.length).toBeGreaterThan(80);
      }
    }
  });
});
