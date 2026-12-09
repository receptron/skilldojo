import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parseInstalled, type InstalledPlugin } from "../core/installed.ts";
import { fail, ok, type Result } from "../core/result.ts";
import { isPluginId, isScope, type SwitchStep } from "../core/switched.ts";
import { errorMessage } from "../errors.ts";

const CLAUDE_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const run = promisify(execFile);

export type ClaudeRun = { timeout_ms?: number; env?: NodeJS.ProcessEnv };

const runClaude = (args: string[], { timeout_ms = CLAUDE_TIMEOUT_MS, env = process.env }: ClaudeRun) =>
  run("claude", args, {
    timeout: timeout_ms,
    env,
    maxBuffer: MAX_OUTPUT_BYTES,
    shell: process.platform === "win32",
  });

export const listInstalledPlugins = async (options: ClaudeRun = {}): Promise<Result<InstalledPlugin[]>> => {
  try {
    const { stdout } = await runClaude(["plugin", "list", "--json"], options);
    return parseInstalled(stdout);
  } catch (error) {
    return fail(`cannot list the installed plugins ("claude plugin list --json"): ${errorMessage(error)}`);
  }
};

export type Switch = SwitchStep;

export const switchArgs = ({ kind, id, scope }: Switch): string[] => ["plugin", kind, "--scope", scope, id];

export const switchPlugin = async (change: Switch, options: ClaudeRun = {}): Promise<Result<true>> => {
  const command = `claude ${switchArgs(change).join(" ")}`;
  if (!isPluginId(change.id) || !isScope(change.scope)) return fail(`refusing to run "${command}"`);
  try {
    await runClaude(switchArgs(change), options);
    return ok(true);
  } catch (error) {
    return fail(`"${command}" failed: ${errorMessage(error)}`);
  }
};
