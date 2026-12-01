import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ProcessEvent } from "@althius/adapter-kit";
import {
  toolRequiresApproval,
  toolRequiresExplicitApproval,
  unattendedTriggerToolRequiresApproval,
} from "@althius/core";
import { describe, expect, it, vi } from "vitest";
import {
  APPROVED_COMPUTER_CLI_IDS,
  buildApprovedInstallArgv,
  computerInstallTool,
  computerToolStatus,
  lookupApprovedComputerCli,
} from "./computer-dev-tools.js";

const FAKE_COMPUTER = { id: "comp-1", kind: "docker" } as never;
const FAKE_CTX = {
  operationId: "op-1",
  traceId: "tr-1",
  spaceId: "space-1",
  userId: "user-1",
  signal: new AbortController().signal,
};

async function* fakeProcessStream(
  stdout: string,
  stderr = "",
  code = 0,
): AsyncIterable<ProcessEvent> {
  if (stdout) yield { type: "stdout", data: stdout };
  if (stderr) yield { type: "stderr", data: stderr };
  yield { type: "exit", code };
}

describe("computer-dev-tools allowlist & security", () => {
  it("accepts only vetted CLIs from the closed allowlist and rejects arbitrary/malicious input", () => {
    expect(APPROVED_COMPUTER_CLI_IDS).toEqual(
      expect.arrayContaining(["claude-code", "codex", "gemini-cli", "vercel", "supabase", "gh"]),
    );
    expect(lookupApprovedComputerCli("claude-code")?.packageName).toBe("@anthropic-ai/claude-code");
    expect(lookupApprovedComputerCli("CODEX")?.packageName).toBe("@openai/codex");
    expect(lookupApprovedComputerCli("evil-pkg; rm -rf /")).toBeNull();
    expect(lookupApprovedComputerCli("https://evil.example/install.sh")).toBeNull();
    expect(lookupApprovedComputerCli("curl")).toBeNull();
  });

  it("builds non-root deterministic argv targeting /home/althius/.local", () => {
    const claude = lookupApprovedComputerCli("claude-code")!;
    expect(buildApprovedInstallArgv(claude)).toEqual({
      argv: [
        "npm",
        "install",
        "--prefix",
        "/home/althius/.local",
        "--global",
        "--no-audit",
        "--no-fund",
        "@anthropic-ai/claude-code",
      ],
    });
    expect(buildApprovedInstallArgv(lookupApprovedComputerCli("gh")!)).toEqual({
      preinstalled: true,
    });
  });

  it("requires explicit human approval for computer_install_tool and allows read-only computer_tool_status", () => {
    expect(toolRequiresExplicitApproval("computer_install_tool")).toBe(true);
    expect(toolRequiresApproval("computer_install_tool", false)).toBe(true);
    expect(toolRequiresApproval("computer_tool_status", false)).toBe(false);
    expect(unattendedTriggerToolRequiresApproval("cron", "computer_tool_status", false)).toBe(
      false,
    );
  });

  it("refuses unapproved tools in computerInstallTool without touching the sandbox", async () => {
    const execute = vi.fn();
    const res = await computerInstallTool({
      sandbox: { execute },
      computer: FAKE_COMPUTER,
      context: FAKE_CTX,
      toolId: "random-untrusted-cli",
    });
    expect("error" in res).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it("installs an approved CLI into user-space and returns OAuth/Vault login instructions", async () => {
    const execute = vi
      .fn()
      .mockReturnValueOnce(fakeProcessStream("added 1 package"))
      .mockReturnValueOnce(
        fakeProcessStream("/home/althius/.local/bin/claude\n1.0.25 (Claude Code)\n"),
      );

    const res = await computerInstallTool({
      sandbox: { execute },
      computer: FAKE_COMPUTER,
      context: FAKE_CTX,
      toolId: "claude-code",
    });

    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.installed).toBe(true);
      expect(res.path).toBe("/home/althius/.local/bin/claude");
      expect(res.version).toContain("1.0.25");
      expect(res.nextSteps.some((s) => s.includes("request_takeover"))).toBe(true);
    }
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("reports installed runtimes and approved CLIs via computerToolStatus", async () => {
    const execute = vi.fn(() =>
      fakeProcessStream(
        [
          "node\t/usr/local/bin/node\tv22.14.0",
          "pnpm\t/usr/local/bin/pnpm\t10.6.5",
          "tmux\t/usr/bin/tmux\ttmux 3.3a",
          "claude\t/home/althius/.local/bin/claude\t1.0.25",
          "codex\tMISSING\t",
        ].join("\n"),
      ),
    );
    const status = await computerToolStatus({
      sandbox: { execute },
      computer: FAKE_COMPUTER,
      context: FAKE_CTX,
      toolIds: ["claude-code", "codex"],
    });
    expect(status.runtimes.find((r) => r.name === "node")).toMatchObject({
      installed: true,
      version: "v22.14.0",
    });
    expect(status.approvedClis.find((c) => c.id === "claude-code")?.installed).toBe(true);
    expect(status.approvedClis.find((c) => c.id === "codex")?.installed).toBe(false);
  });

  it("computer Dockerfile pins Node 22 LTS with SHA256, enables tmux & NPM_CONFIG_PREFIX, and keeps non-root USER 1000:1000", () => {
    const dockerfile = readFileSync(
      resolve(__dirname, "../../../infra/sandboxes/computer/Dockerfile"),
      "utf8",
    );
    expect(dockerfile).toContain("ARG NODE_VERSION=22.14.0");
    expect(dockerfile).toContain(
      "69b09dba5c8dcb05c4e4273a4340db1005abeafe3927efda2bc5b249e80437ec",
    );
    expect(dockerfile).toContain(
      "08bfbf538bad0e8cbb0269f0173cca28d705874a67a22f60b57d99dc99e30050",
    );
    expect(dockerfile).toContain("NPM_CONFIG_PREFIX=/home/althius/.local");
    expect(dockerfile).toContain("tmux");
    expect(dockerfile).toContain("USER 1000:1000");
  });
});
