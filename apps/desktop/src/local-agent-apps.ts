import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LocalAiAppDetection, LocalAiAppId } from "@althius/contracts";
import {
  AGENT_IMPORT_MAX_FILE_LENGTH,
  AGENT_IMPORT_MAX_FILES,
  AGENT_IMPORT_MAX_TOTAL_LENGTH,
} from "@althius/contracts";

interface LocalAppSpec {
  id: LocalAiAppId;
  label: string;
  folderName: string;
  dir: (
    homeDir: string,
    platform: NodeJS.Platform,
    env: Record<string, string | undefined>,
  ) => string;
}

function joinForPlatform(platform: NodeJS.Platform, ...parts: string[]): string {
  return platform === "win32" ? path.win32.join(...parts) : path.posix.join(...parts);
}

const APP_SPECS: readonly LocalAppSpec[] = [
  {
    id: "claude-code",
    label: "Claude Code",
    folderName: ".claude",
    dir: (homeDir, platform) => joinForPlatform(platform, homeDir, ".claude"),
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    folderName: "Claude",
    dir: (homeDir, platform, env) =>
      platform === "win32"
        ? joinForPlatform(
            platform,
            env.APPDATA ?? joinForPlatform(platform, homeDir, "AppData", "Roaming"),
            "Claude",
          )
        : platform === "darwin"
          ? joinForPlatform(platform, homeDir, "Library", "Application Support", "Claude")
          : joinForPlatform(platform, homeDir, ".config", "Claude"),
  },
  {
    id: "cursor",
    label: "Cursor",
    folderName: ".cursor",
    dir: (homeDir, platform) => joinForPlatform(platform, homeDir, ".cursor"),
  },
  {
    id: "codex",
    label: "Codex",
    folderName: ".codex",
    dir: (homeDir, platform) => joinForPlatform(platform, homeDir, ".codex"),
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    folderName: ".gemini",
    dir: (homeDir, platform) => joinForPlatform(platform, homeDir, ".gemini"),
  },
  {
    id: "openclaw",
    label: "OpenClaw",
    folderName: ".openclaw",
    dir: (homeDir, platform) => joinForPlatform(platform, homeDir, ".openclaw"),
  },
  {
    id: "hermes",
    label: "Hermes",
    folderName: ".hermes",
    dir: (homeDir, platform) => joinForPlatform(platform, homeDir, ".hermes"),
  },
];

const EXCLUDED_SECRET_FILES =
  /(?:^|\/)(?:\.env(?:\..*)?|auth\.json|credentials\.json|secrets?\.json|.*\.pem|.*\.key|id_rsa|id_ed25519)$/i;

export interface LocalAppsFs {
  homeDir: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  exists: (target: string) => boolean;
  readDirEntries: (
    target: string,
  ) => Array<{ name: string; isDirectory: boolean; isFile: boolean }>;
  fileSize: (target: string) => number;
  readTextFile: (target: string) => string;
}

export function defaultLocalAppsFs(): LocalAppsFs {
  return {
    homeDir: os.homedir(),
    platform: process.platform,
    env: process.env,
    exists: (target) => existsSync(target),
    readDirEntries: (target) =>
      readdirSync(target, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
      })),
    fileSize: (target) => statSync(target).size,
    readTextFile: (target) => readFileSync(target, "utf8"),
  };
}

/** E12: Detection inspects ONLY folder names/existence, never file contents. */
export function scanLocalAgentApps(
  fs: Pick<LocalAppsFs, "homeDir" | "platform" | "env" | "exists">,
): LocalAiAppDetection[] {
  const detected: LocalAiAppDetection[] = [];
  for (const spec of APP_SPECS) {
    const dir = spec.dir(fs.homeDir, fs.platform, fs.env);
    try {
      if (fs.exists(dir)) {
        detected.push({ id: spec.id, label: spec.label, folderName: spec.folderName });
      }
    } catch {
      // Unreadable home subdirectory is simply omitted.
    }
  }
  return detected;
}

/** Reads only Markdown instruction/skill/memory files after explicit user selection; skips secrets. */
export function readLocalAgentAppFiles(
  appId: LocalAiAppId,
  fs: LocalAppsFs = defaultLocalAppsFs(),
): Array<{ path: string; content: string }> {
  const spec = APP_SPECS.find((entry) => entry.id === appId);
  if (!spec) return [];
  const root = spec.dir(fs.homeDir, fs.platform, fs.env);
  if (!fs.exists(root)) return [];

  const collected: Array<{ path: string; content: string }> = [];
  let totalBytes = 0;

  const walk = (absDir: string, relPrefix: string, depth: number) => {
    if (depth > 4 || collected.length >= AGENT_IMPORT_MAX_FILES) return;
    let entries: Array<{ name: string; isDirectory: boolean; isFile: boolean }>;
    try {
      entries = fs.readDirEntries(absDir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (collected.length >= AGENT_IMPORT_MAX_FILES) break;
      if (entry.name.startsWith(".") && entry.name !== ".hermes.md") continue;
      if (entry.name === "node_modules") continue;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const abs = joinForPlatform(fs.platform, absDir, entry.name);
      if (entry.isDirectory) {
        walk(abs, rel, depth + 1);
        continue;
      }
      if (!entry.isFile) continue;
      if (!rel.toLowerCase().endsWith(".md") || EXCLUDED_SECRET_FILES.test(rel)) continue;
      try {
        const size = fs.fileSize(abs);
        if (size <= 0 || size > AGENT_IMPORT_MAX_FILE_LENGTH) continue;
        if (totalBytes + size > AGENT_IMPORT_MAX_TOTAL_LENGTH) continue;
        const content = fs.readTextFile(abs);
        collected.push({ path: rel, content });
        totalBytes += content.length;
      } catch {
        // Ignore individual unreadable files.
      }
    }
  };

  walk(root, "", 0);
  return collected;
}
