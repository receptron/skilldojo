import { parseTarget, toggle } from "../core/toggle.ts";
import { SkllzError } from "../errors.ts";
import { loadConfig, saveConfig } from "../io/config-store.ts";
import { output, type Command } from "./context.ts";
import { locked } from "./locked.ts";
import { APPLY_NOTE } from "../core/notes.ts";

const switchTo =
  (enabled: boolean): Command =>
  async (context, args) => {
    const verb = enabled ? "on" : "off";
    if (args.length === 0) throw new SkllzError(`usage: skllz ${verb} <source>[/<skill>] ...`);
    const start = await loadConfig(context.home);
    const config = args.reduce((current, text) => {
      const target = parseTarget(text);
      const next = target.ok ? toggle(current, target.value, enabled) : target;
      if (!next.ok) throw new SkllzError(next.error);
      return next.value;
    }, start);
    await saveConfig(context.home, config);
    return output({ switched: args, enabled }, [`${verb}: ${args.join(", ")}`, APPLY_NOTE]);
  };

export const on = locked(switchTo(true));
export const off = locked(switchTo(false));
