import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { lockVerdict, parseLockPid } from "../core/lock.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { readTextIfExists } from "./files.ts";

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
};

const isExisting = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "EEXIST";

const acquire = async (file: string, retried: boolean): Promise<void> => {
  try {
    await writeFile(file, `${process.pid}\n`, { flag: "wx" });
  } catch (error) {
    if (!isExisting(error)) throw new SkllzError(`cannot create the lock ${file}: ${errorMessage(error)}`);
    const text = (await readTextIfExists(file)) ?? "";
    if (retried || lockVerdict(text, isAlive) === "held") {
      throw new SkllzError(`another skllz is running (pid ${parseLockPid(text) ?? "unknown"}); if not, delete ${file}`);
    }
    await rm(file, { force: true });
    await acquire(file, true);
  }
};

export const withLock = async <T>(home: string, work: () => Promise<T>): Promise<T> => {
  await mkdir(home, { recursive: true });
  const file = path.join(home, "lock");
  await acquire(file, false);
  try {
    return await work();
  } finally {
    await rm(file, { force: true });
  }
};
