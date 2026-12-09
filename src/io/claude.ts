import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parseInstalled, type InstalledPlugin } from "../core/installed.ts";
import { fail, type Result } from "../core/result.ts";
import { errorMessage } from "../errors.ts";

const CLAUDE_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const run = promisify(execFile);

export type ClaudeRun = { timeout_ms?: number; env?: NodeJS.ProcessEnv };

export const listInstalledPlugins = async ({
  timeout_ms = CLAUDE_TIMEOUT_MS,
  env = process.env,
}: ClaudeRun = {}): Promise<Result<InstalledPlugin[]>> => {
  try {
    const { stdout } = await run("claude", ["plugin", "list", "--json"], {
      timeout: timeout_ms,
      env,
      maxBuffer: MAX_OUTPUT_BYTES,
      shell: process.platform === "win32",
    });
    return parseInstalled(stdout);
  } catch (error) {
    return fail(`cannot list the installed plugins ("claude plugin list --json"): ${errorMessage(error)}`);
  }
};
