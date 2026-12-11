export const INSTALL_DIR = "node_modules";
export const PACKAGE_FILES = ["package.json", "yarn.lock", "package-lock.json", "pnpm-lock.yaml", "bun.lock"] as const;

export type FoundInstall = { dir: string; fingerprint: string | null };
export type NextFolder = { fingerprint: string | null; installed: boolean };
export type InstallPlan = { keep: string[]; reinstall: string[] };

type Verdict = "keep" | "reinstall" | "drop";

const verdictFor = (found: FoundInstall, next: NextFolder | undefined): Verdict => {
  if (next === undefined || next.installed || next.fingerprint === null) return "drop";
  return found.fingerprint === next.fingerprint ? "keep" : "reinstall";
};

export const planInstalls = (found: readonly FoundInstall[], next: ReadonlyMap<string, NextFolder>): InstallPlan => {
  const verdicts = found.map((install) => ({ dir: install.dir, verdict: verdictFor(install, next.get(install.dir)) }));
  const dirsWith = (verdict: Verdict) =>
    verdicts.filter((entry) => entry.verdict === verdict).map((entry) => entry.dir);
  return { keep: dirsWith("keep"), reinstall: dirsWith("reinstall") };
};

const shown = (dir: string): string => (dir === "" ? "the plugin folder" : dir);

export const installLines = (plan: InstallPlan): string[] => [
  ...plan.keep.map((dir) => `kept the installed dependencies in ${shown(dir)}`),
  ...plan.reinstall.map(
    (dir) =>
      `${shown(dir)}: package.json or its lockfile changed, so its installed dependencies were removed; install them again`,
  ),
];

export const carryFailedLine = (dir: string, reason: string): string =>
  `${shown(dir)}: could not keep its installed dependencies (${reason}); install them again`;
