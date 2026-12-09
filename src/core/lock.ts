export type LockVerdict = "held" | "stale";

export const parseLockPid = (text: string): number | null => {
  const pid = Number(text.trim());
  return Number.isInteger(pid) && pid > 0 ? pid : null;
};

export const lockVerdict = (text: string, isAlive: (pid: number) => boolean): LockVerdict => {
  const pid = parseLockPid(text);
  return pid !== null && isAlive(pid) ? "held" : "stale";
};
