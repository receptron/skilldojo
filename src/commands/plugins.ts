import { elsewhereData, elsewhereLines, sharedNames } from "../core/loaded.ts";
import { fail, ok, type Result } from "../core/result.ts";
import type { InstalledPlugin } from "../core/installed.ts";
import {
  isSwitch,
  recordAfter,
  restoreSteps,
  switchSteps,
  type Step,
  type Steps,
  type Switched,
} from "../core/switched.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { listInstalledPlugins, switchArgs, switchPlugin } from "../io/claude.ts";
import { loadConfig } from "../io/config-store.ts";
import { gatherElsewhere } from "../io/loaded.ts";
import { linkedNames } from "../io/links.ts";
import { withLock } from "../io/lock.ts";
import { loadSwitched, saveSwitched } from "../io/switched-store.ts";
import { output, type Command, type CommandOutput, type Context } from "./context.ts";
import { currentPlan } from "./plan.ts";

const view: Command = async (context) => {
  const config = await loadConfig(context.home);
  const ours = await linkedNames(context.home);
  const [plan, seen] = await Promise.all([currentPlan(context.home, config), gatherElsewhere(ours)]);
  const shared = sharedNames(plan.copies, seen.elsewhere);
  const lines = elsewhereLines(seen.elsewhere);
  return output(
    { ...elsewhereData(seen.elsewhere), shared },
    lines.length === 0 ? ["nothing else loads: no installed plugins and no standalone skills"] : lines,
    [...seen.warnings, ...shared],
  );
};

const RESTART_NOTE = "a running Claude Code session picks this up when it restarts";

type Ran = { record: Switched; lines: string[]; failures: string[]; switched: boolean };

const describe = (step: Step, dryRun: boolean): string => {
  if (step.kind === "skip") return `${step.id} (${step.scope}): ${step.reason}, left as it is`;
  if (step.kind === "forget")
    return `${step.id} (${step.scope}): ${step.reason}, ${dryRun ? "would drop" : "dropped"} from the record`;
  if (dryRun) return `would run: claude ${switchArgs(step).join(" ")}`;
  return `${step.kind === "disable" ? "switched off" : "switched on"}: ${step.id} (${step.scope})`;
};

const runSwitch = async (step: Step, dryRun: boolean): Promise<Result<boolean>> => {
  if (!isSwitch(step) || dryRun) return ok(false);
  const switched = await switchPlugin(step);
  return switched.ok ? ok(true) : fail(switched.error);
};

const undoOf = (step: Step): string => {
  if (!isSwitch(step)) return "";
  const undo = switchArgs({ ...step, kind: step.kind === "disable" ? "enable" : "disable" });
  return `; to undo it: claude ${undo.join(" ")}`;
};

const saveAfter = async (context: Context, step: Step, record: Switched): Promise<void> => {
  try {
    await saveSwitched(context.home, record);
  } catch (error) {
    throw new SkllzError(
      `${describe(step, false)}, but the record could not be saved (${errorMessage(error)})${undoOf(step)}`,
    );
  }
};

const runStep = async (context: Context, step: Step, ran: Ran): Promise<Ran> => {
  const switched = await runSwitch(step, context.options.dryRun);
  if (!switched.ok) return { ...ran, failures: [...ran.failures, switched.error] };
  const record = recordAfter(ran.record, step);
  if (!context.options.dryRun && JSON.stringify(record) !== JSON.stringify(ran.record))
    await saveAfter(context, step, record);
  const lines = [...ran.lines, describe(step, context.options.dryRun)];
  return { record, lines, failures: ran.failures, switched: ran.switched || switched.value };
};

const runSteps = (context: Context, steps: readonly Step[], record: Switched): Promise<Ran> =>
  steps.reduce(
    async (previous, step) => runStep(context, step, await previous),
    Promise.resolve<Ran>({ record, lines: [], failures: [], switched: false }),
  );

const stepsFor = (
  sub: string,
  ids: readonly string[],
  listed: readonly InstalledPlugin[],
  record: Switched,
): Result<Steps> => {
  if (sub === "restore")
    return ids.length === 0 ? ok(restoreSteps(record, listed)) : fail("plugins restore takes no ids");
  if (ids.length === 0) return fail(`plugins ${sub} needs at least one plugin id (see "skllz plugins")`);
  return ok(switchSteps(ids, listed, sub === "off" ? "disable" : "enable"));
};

const ranOutput = (steps: readonly Step[], ran: Ran): CommandOutput => {
  const lines = ran.lines.length === 0 ? ["nothing recorded to restore"] : ran.lines;
  const result = output(
    { steps, recorded: ran.record.plugins },
    lines,
    ran.failures,
    ran.switched ? [RESTART_NOTE] : [],
  );
  return ran.failures.length > 0 ? { ...result, failed: true } : result;
};

export const switchCommand = async (context: Context, sub: string, ids: readonly string[]): Promise<CommandOutput> => {
  const [listed, record] = await Promise.all([listInstalledPlugins(), loadSwitched(context.home)]);
  if (!listed.ok) throw new SkllzError(listed.error);
  const planned = stepsFor(sub, ids, listed.value, record);
  if (!planned.ok) throw new SkllzError(planned.error);
  const { steps, errors } = planned.value;
  if (errors.length > 0) return { ...output({ steps: [], recorded: record.plugins }, [], errors), failed: true };
  if (!context.options.dryRun && steps.length > 0) await saveSwitched(context.home, record);
  return ranOutput(steps, await runSteps(context, steps, record));
};

const SWITCHES = ["off", "on", "restore"];

const pluginsLocked: Command = (context, args) => {
  const [sub, ...ids] = args;
  if (sub === undefined) return view(context, args);
  if (!SWITCHES.includes(sub)) throw new SkllzError(`unknown "plugins ${sub}"; use off, on or restore`);
  return switchCommand(context, sub, ids);
};

export const plugins: Command = (context, args) => withLock(context.home, () => pluginsLocked(context, args));
