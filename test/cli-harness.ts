import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const run = promisify(execFile);

export type CliResult = { code: number; stdout: string; stderr: string };

export const cliIn = (home: string, extraEnv: NodeJS.ProcessEnv = {}) => {
  const skllz = async (...args: string[]): Promise<CliResult> => {
    const { FORCE_COLOR: __force, NO_COLOR: __none, ...inherited } = process.env;
    const env = {
      ...inherited,
      HOME: home,
      USERPROFILE: home,
      SKLLZ_HOME: path.join(home, ".skllz"),
      CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
      ...extraEnv,
    };
    try {
      const { stdout, stderr } = await run(process.execPath, [CLI, ...args], { env });
      return { code: 0, stdout, stderr };
    } catch (error) {
      const failed = error instanceof Error && "stdout" in error && "stderr" in error && "code" in error ? error : null;
      return {
        code: Number(failed?.code ?? 1),
        stdout: String(failed?.stdout ?? ""),
        stderr: String(failed?.stderr ?? ""),
      };
    }
  };
  const json = async (...args: string[]): Promise<unknown> => JSON.parse((await skllz(...args, "--json")).stdout);
  return { skllz, json };
};
