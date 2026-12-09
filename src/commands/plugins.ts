import { elsewhereData, elsewhereLines, sharedNames } from "../core/loaded.ts";
import { loadConfig } from "../io/config-store.ts";
import { gatherElsewhere } from "../io/loaded.ts";
import { withLock } from "../io/lock.ts";
import { output, type Command } from "./context.ts";
import { currentPlan } from "./plan.ts";

const pluginsLocked: Command = async (context) => {
  const config = await loadConfig(context.home);
  const [plan, seen] = await Promise.all([currentPlan(context.home, config), gatherElsewhere()]);
  const shared = sharedNames(plan.copies, seen.elsewhere);
  const lines = elsewhereLines(seen.elsewhere);
  return output(
    { ...elsewhereData(seen.elsewhere), shared },
    lines.length === 0 ? ["nothing else loads: no installed plugins and no standalone skills"] : lines,
    [...seen.warnings, ...shared],
  );
};

export const plugins: Command = (context, args) => withLock(context.home, () => pluginsLocked(context, args));
