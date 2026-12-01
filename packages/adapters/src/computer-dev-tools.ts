import type {
  AdapterContext,
  ComputerRef,
  ProcessEvent,
  SandboxProvider,
} from "@althius/adapter-kit";

async function collectSandboxExec(
  stream: AsyncIterable<ProcessEvent>,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  let exitCode = 0;
  for await (const event of stream) {
    if (event.type === "stdout") stdout += event.data;
    else if (event.type === "stderr") stderr += event.data;
    else if (event.type === "exit") exitCode = event.code;
  }
  return { exitCode, stdout, stderr };
}

export type ApprovedComputerCliId =
  | "claude-code"
  | "codex"
  | "gemini-cli"
  | "vercel"
  | "supabase"
  | "wrangler"
  | "gh"
  | "hermes";

export interface ApprovedComputerCliSpec {
  id: ApprovedComputerCliId;
  displayName: string;
  vendor: string;
  binary: string;
  installer: "npm" | "uv" | "preinstalled";
  packageName?: string;
  versionArgs: readonly string[];
  oauthLoginHint: string;
  vaultEnvHint: string;
  summary: string;
}

/**
 * Closed allowlist of vetted coding and deployment CLIs that may be installed into a bot's
 * isolated persistent computer (`/home/althius/.local/bin`, non-root UID 1000).
 * Never accepts arbitrary package names, URLs, or shell scripts.
 */
export const APPROVED_COMPUTER_CLI_CATALOG: Readonly<
  Record<ApprovedComputerCliId, ApprovedComputerCliSpec>
> = {
  "claude-code": {
    id: "claude-code",
    displayName: "Claude Code CLI",
    vendor: "Anthropic",
    binary: "claude",
    installer: "npm",
    packageName: "@anthropic-ai/claude-code",
    versionArgs: ["--version"],
    oauthLoginHint:
      "Run `claude` in terminal and call request_takeover so the user completes Anthropic OAuth login in the bot's browser.",
    vaultEnvHint: "Or ask the user to store ANTHROPIC_API_KEY via request_secret.",
    summary: "Anthropic's official terminal coding agent CLI.",
  },
  codex: {
    id: "codex",
    displayName: "OpenAI Codex CLI",
    vendor: "OpenAI",
    binary: "codex",
    installer: "npm",
    packageName: "@openai/codex",
    versionArgs: ["--version"],
    oauthLoginHint:
      "Run `codex login` and call request_takeover so the user signs in via ChatGPT/OpenAI OAuth in the bot's browser.",
    vaultEnvHint: "Or ask the user to store OPENAI_API_KEY via request_secret.",
    summary: "OpenAI's official terminal coding agent CLI.",
  },
  "gemini-cli": {
    id: "gemini-cli",
    displayName: "Gemini CLI",
    vendor: "Google",
    binary: "gemini",
    installer: "npm",
    packageName: "@google/gemini-cli",
    versionArgs: ["--version"],
    oauthLoginHint:
      "Run `gemini` and call request_takeover so the user completes Google OAuth login in the bot's browser.",
    vaultEnvHint: "Or ask the user to store GEMINI_API_KEY via request_secret.",
    summary: "Google's official open-source Gemini terminal coding CLI.",
  },
  vercel: {
    id: "vercel",
    displayName: "Vercel CLI",
    vendor: "Vercel",
    binary: "vercel",
    installer: "npm",
    packageName: "vercel",
    versionArgs: ["--version"],
    oauthLoginHint:
      "Run `vercel login` and call request_takeover so the user approves the login in the browser.",
    vaultEnvHint: "Or store VERCEL_TOKEN via request_secret.",
    summary: "Official Vercel deployment and preview CLI.",
  },
  supabase: {
    id: "supabase",
    displayName: "Supabase CLI",
    vendor: "Supabase",
    binary: "supabase",
    installer: "npm",
    packageName: "supabase",
    versionArgs: ["--version"],
    oauthLoginHint: "Run `supabase login` and call request_takeover to sign in.",
    vaultEnvHint: "Or store SUPABASE_ACCESS_TOKEN via request_secret.",
    summary: "Official Supabase database and edge-functions CLI.",
  },
  wrangler: {
    id: "wrangler",
    displayName: "Cloudflare Wrangler CLI",
    vendor: "Cloudflare",
    binary: "wrangler",
    installer: "npm",
    packageName: "wrangler",
    versionArgs: ["--version"],
    oauthLoginHint: "Run `wrangler login` and call request_takeover to sign in.",
    vaultEnvHint: "Or store CLOUDFLARE_API_TOKEN via request_secret.",
    summary: "Official Cloudflare Workers & Pages CLI.",
  },
  gh: {
    id: "gh",
    displayName: "GitHub CLI",
    vendor: "GitHub",
    binary: "gh",
    installer: "preinstalled",
    versionArgs: ["--version"],
    oauthLoginHint:
      "Run `gh auth login --web` and call request_takeover so the user enters the device code in the browser.",
    vaultEnvHint: "Or connect GitHub via connect_app / store GH_TOKEN via request_secret.",
    summary: "Official GitHub CLI (pre-installed in bot computer image).",
  },
  hermes: {
    id: "hermes",
    displayName: "Hermes Agent CLI (container-isolated)",
    vendor: "Nous Research",
    binary: "hermes",
    installer: "uv",
    packageName: "hermes-agent",
    versionArgs: ["--version"],
    oauthLoginHint:
      "Runs strictly inside this single bot's isolated container home; never shares memory across workspaces.",
    vaultEnvHint: "Configure provider API keys via request_secret if needed.",
    summary: "Optional Hermes CLI isolated inside this bot's own sandbox container.",
  },
};

export const APPROVED_COMPUTER_CLI_IDS = Object.keys(
  APPROVED_COMPUTER_CLI_CATALOG,
) as ApprovedComputerCliId[];

export function lookupApprovedComputerCli(rawId: string): ApprovedComputerCliSpec | null {
  const normalized = rawId.trim().toLowerCase();
  if (normalized in APPROVED_COMPUTER_CLI_CATALOG) {
    return APPROVED_COMPUTER_CLI_CATALOG[normalized as ApprovedComputerCliId];
  }
  return null;
}

/**
 * Builds the deterministic, non-root argv to install one allowlisted CLI into `/home/althius/.local`.
 * Never interpolates user strings into a shell command.
 */
export function buildApprovedInstallArgv(
  spec: ApprovedComputerCliSpec,
): { argv: string[] } | { preinstalled: true } {
  if (spec.installer === "preinstalled") {
    return { preinstalled: true };
  }
  if (spec.installer === "npm") {
    return {
      argv: [
        "npm",
        "install",
        "--prefix",
        "/home/althius/.local",
        "--global",
        "--no-audit",
        "--no-fund",
        spec.packageName!,
      ],
    };
  }
  return {
    argv: ["uv", "tool", "install", "--force", spec.packageName!],
  };
}

const RUNTIME_BINARIES = ["node", "npm", "pnpm", "git", "gh", "python3", "uv", "tmux"] as const;

/**
 * Checks which approved coding CLIs and base dev runtimes are installed inside the bot's computer.
 * Pure read-only status inspection (no packages installed, no secrets read).
 */
export async function computerToolStatus(input: {
  sandbox: Pick<SandboxProvider, "execute">;
  computer: ComputerRef;
  context: AdapterContext;
  toolIds?: string[];
}) {
  const requested: ApprovedComputerCliSpec[] =
    input.toolIds && input.toolIds.length > 0
      ? input.toolIds
          .map((id) => lookupApprovedComputerCli(id))
          .filter((s): s is ApprovedComputerCliSpec => s !== null)
      : APPROVED_COMPUTER_CLI_IDS.map((id) => APPROVED_COMPUTER_CLI_CATALOG[id]);

  // Single lightweight read-only shell probe using static binary names from the allowlist.
  const binsToCheck = [...new Set([...RUNTIME_BINARIES, ...requested.map((spec) => spec.binary)])];
  const script = binsToCheck
    .map(
      (bin) =>
        `if command -v ${bin} >/dev/null 2>&1; then printf '%s\\t%s\\t%s\\n' "${bin}" "$(command -v ${bin})" "$(${bin} --version 2>&1 | head -n 1 | tr '\\t\\r\\n' '   ')"; else printf '%s\\tMISSING\\t\\n' "${bin}"; fi`,
    )
    .join("\n");

  const execResult = await collectSandboxExec(
    input.sandbox.execute(
      input.computer,
      {
        argv: ["bash", "-lc", script],
        timeoutMs: 15_000,
      },
      input.context,
    ),
  );

  const byBin = new Map<string, { installed: boolean; path?: string; version?: string }>();
  for (const line of execResult.stdout.split("\n")) {
    const [bin, loc, ver] = line.split("\t");
    if (!bin) continue;
    if (loc && loc !== "MISSING") {
      byBin.set(bin, {
        installed: true,
        path: loc.trim(),
        ...(ver?.trim() ? { version: ver.trim().slice(0, 120) } : {}),
      });
    } else {
      byBin.set(bin, { installed: false });
    }
  }

  return {
    runtimes: RUNTIME_BINARIES.map((bin) => ({
      name: bin,
      ...(byBin.get(bin) ?? { installed: false }),
    })),
    approvedClis: requested.map((spec) => ({
      id: spec.id,
      displayName: spec.displayName,
      vendor: spec.vendor,
      binary: spec.binary,
      installer: spec.installer,
      ...(byBin.get(spec.binary) ?? { installed: false }),
    })),
  };
}

/**
 * Installs one allowlisted CLI into `/home/althius/.local/bin` inside the bot's isolated computer.
 * Always gated by explicit user approval (`EXPLICIT_APPROVAL_BUILTIN_TOOLS`) before execution.
 */
export async function computerInstallTool(input: {
  sandbox: Pick<SandboxProvider, "execute">;
  computer: ComputerRef;
  context: AdapterContext;
  toolId: string;
}) {
  const spec = lookupApprovedComputerCli(input.toolId);
  if (!spec) {
    return {
      error: `Tool "${input.toolId}" is not in the approved CLI allowlist. Approved tools: ${APPROVED_COMPUTER_CLI_IDS.join(", ")}.`,
    };
  }

  const installSpec = buildApprovedInstallArgv(spec);
  if (!("preinstalled" in installSpec)) {
    const installRes = await collectSandboxExec(
      input.sandbox.execute(
        input.computer,
        {
          argv: installSpec.argv,
          env: {
            NPM_CONFIG_PREFIX: "/home/althius/.local",
            PATH: "/home/althius/.local/bin:/usr/local/bin:/usr/bin:/bin",
          },
          timeoutMs: 180_000,
        },
        input.context,
      ),
    );
    if (installRes.exitCode !== 0) {
      return {
        error: `Failed to install ${spec.displayName} (exit ${installRes.exitCode}).`,
        toolId: spec.id,
        stderr: (installRes.stderr || installRes.stdout || "").slice(-1_200),
      };
    }
  }

  const verify = await collectSandboxExec(
    input.sandbox.execute(
      input.computer,
      {
        argv: [
          "bash",
          "-lc",
          `command -v ${spec.binary} && ${spec.binary} ${spec.versionArgs.join(" ")} 2>&1 | head -n 1`,
        ],
        timeoutMs: 15_000,
      },
      input.context,
    ),
  );
  const lines = verify.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  return {
    installed: verify.exitCode === 0,
    toolId: spec.id,
    displayName: spec.displayName,
    vendor: spec.vendor,
    binary: spec.binary,
    path: lines[0] ?? null,
    version: lines[1] ?? null,
    nextSteps: [spec.oauthLoginHint, spec.vaultEnvHint],
  };
}
