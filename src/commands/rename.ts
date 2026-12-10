import { rename as renameSkill } from "../core/rename.ts";
import { parseTarget } from "../core/toggle.ts";
import { SkllzError } from "../errors.ts";
import { loadConfig, saveConfig } from "../io/config-store.ts";
import { output, type Command } from "./context.ts";
import { locked } from "./locked.ts";
import { APPLY_NOTE } from "../core/notes.ts";

const USAGE = "usage: skllz rename <source>/<skill> <new-name>, or skllz rename <source>/<skill> --reset";

const requestOf = (args: readonly string[], reset: boolean): { target: string; as: string | null } => {
  const [target, as, ...rest] = args;
  if (target === undefined || rest.length > 0 || reset !== (as === undefined)) throw new SkllzError(USAGE);
  return { target, as: as ?? null };
};

const sharedWarning = (as: string, keys: readonly string[]): string[] =>
  keys.length === 0 ? [] : [`${keys.join(", ")} is also written as ${as}; switching it on would stop "skllz apply"`];

export const rename: Command = locked(async (context, args) => {
  const request = requestOf(args, context.options.reset);
  const target = parseTarget(request.target);
  const renamed = target.ok ? renameSkill(await loadConfig(context.home), target.value, request.as) : target;
  if (!renamed.ok) throw new SkllzError(renamed.error);
  await saveConfig(context.home, renamed.value.config);
  const { as, sharedWithOff } = renamed.value;
  const line = as === null ? `${request.target}: back to its own name` : `${request.target} -> ${as}`;
  return output({ skill: request.target, as }, [line, APPLY_NOTE], as === null ? [] : sharedWarning(as, sharedWithOff));
});
