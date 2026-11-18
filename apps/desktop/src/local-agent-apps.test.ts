import { describe, expect, it, vi } from "vitest";
import {
  type LocalAppsFs,
  readLocalAgentAppFiles,
  scanLocalAgentApps,
} from "./local-agent-apps.js";

describe("F11 Electron-only local AI app detection", () => {
  it("detects only app names/presence without reading any file contents during scan", () => {
    const readTextFile = vi.fn(() => {
      throw new Error("must not read contents during scan");
    });
    const fs = {
      homeDir: "/home/alice",
      platform: "linux" as const,
      env: {},
      exists: (target: string) =>
        target === "/home/alice/.claude" || target === "/home/alice/.cursor",
      readTextFile,
    };

    const found = scanLocalAgentApps(fs);
    expect(found).toEqual([
      { id: "claude-code", label: "Claude Code", folderName: ".claude" },
      { id: "cursor", label: "Cursor", folderName: ".cursor" },
    ]);
    expect(readTextFile).not.toHaveBeenCalled();
  });

  it("reads only Markdown files after selection and never reads .env/auth/key files", () => {
    const fs: LocalAppsFs = {
      homeDir: "/home/alice",
      platform: "linux",
      env: {},
      exists: (p) => p === "/home/alice/.claude",
      readDirEntries: (dir) =>
        dir === "/home/alice/.claude"
          ? [
              { name: "CLAUDE.md", isDirectory: false, isFile: true },
              { name: ".env", isDirectory: false, isFile: true },
              { name: "credentials.json", isDirectory: false, isFile: true },
              { name: "secret.key", isDirectory: false, isFile: true },
            ]
          : [],
      fileSize: () => 24,
      readTextFile: (p) => {
        if (p.endsWith("CLAUDE.md")) return "# Instructions\nFollow style.";
        throw new Error(`Must not read secret file: ${p}`);
      },
    };

    const files = readLocalAgentAppFiles("claude-code", fs);
    expect(files).toEqual([{ path: "CLAUDE.md", content: "# Instructions\nFollow style." }]);
  });
});
