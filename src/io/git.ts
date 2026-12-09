import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { SkllzError, errorMessage } from "../errors.ts";

const GIT_TIMEOUT_MS = 120_000;
const run = promisify(execFile);
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0" };

const stderrOf = (error: unknown): string =>
  error instanceof Error && "stderr" in error && typeof error.stderr === "string" && error.stderr.trim() !== ""
    ? error.stderr.trim()
    : errorMessage(error);

const git = async (args: readonly string[]): Promise<string> => {
  try {
    const { stdout } = await run("git", [...args], { timeout: GIT_TIMEOUT_MS, env: GIT_ENV });
    return stdout.trim();
  } catch (error) {
    throw new SkllzError(`git ${args.join(" ")} failed: ${stderrOf(error)}`);
  }
};

export const gitClone = async (url: string, dir: string, ref?: string): Promise<void> => {
  await git(["clone", "--quiet", ...(ref === undefined ? [] : ["--branch", ref]), "--", url, dir]);
};

export const gitPull = async (dir: string): Promise<void> => {
  await git(["-C", dir, "pull", "--quiet", "--ff-only"]);
};

export const gitWorkTree = async (dir: string): Promise<string | null> => {
  try {
    const { stdout } = await run("git", ["-C", dir, "rev-parse", "--show-toplevel"], { timeout: GIT_TIMEOUT_MS });
    return stdout.trim() || null;
  } catch {
    return null;
  }
};
