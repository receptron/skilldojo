import { z } from "zod";
import type { InstalledPlugin } from "./installed.ts";
import { describeIssues } from "./issues.ts";
import { fail, ok, type Result } from "./result.ts";

const PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SCOPES: readonly string[] = ["user", "project", "local"];

export const isPluginId = (id: string): boolean => PLUGIN_ID.test(id);
export const isScope = (scope: string): boolean => SCOPES.includes(scope);

const switchedSchema = z.strictObject({
  version: z.literal(1),
  plugins: z.array(z.strictObject({ id: z.string().regex(PLUGIN_ID), scope: z.string().refine(isScope) })),
});

export type Switched = z.infer<typeof switchedSchema>;
export type SwitchedPlugin = Switched["plugins"][number];

export const emptySwitched = (): Switched => ({ version: 1, plugins: [] });

export const parseSwitched = (value: unknown): Result<Switched> => {
  const parsed = switchedSchema.safeParse(value);
  return parsed.success ? ok(parsed.data) : fail(describeIssues(parsed.error));
};

export const withPlugin = (record: Switched, plugin: SwitchedPlugin): Switched => ({
  version: 1,
  plugins: [...record.plugins.filter((item) => item.id !== plugin.id), plugin],
});

export const withoutPlugin = (record: Switched, id: string): Switched => ({
  version: 1,
  plugins: record.plugins.filter((item) => item.id !== id),
});

export type Step =
  | { kind: "disable" | "enable"; id: string; scope: string }
  | { kind: "forget"; id: string; reason: string }
  | { kind: "skip"; id: string; reason: string };

export type Steps = { steps: Step[]; errors: string[] };

export type SwitchStep = Extract<Step, { scope: string }>;

export const isSwitch = (step: Step): step is SwitchStep => step.kind === "disable" || step.kind === "enable";

const NONE: Steps = { steps: [], errors: [] };

const lookup = (id: string, listed: readonly InstalledPlugin[]): Result<InstalledPlugin> => {
  if (!isPluginId(id)) return fail(`"${id}" is not a plugin id (<name>@<marketplace>)`);
  const found = listed.find((plugin) => plugin.id === id);
  if (found === undefined) return fail(`${id} is not installed`);
  return isScope(found.scope) ? ok(found) : fail(`${id} has scope "${found.scope}", which skllz does not switch`);
};

const stepFor = (id: string, listed: readonly InstalledPlugin[], kind: "disable" | "enable"): Steps => {
  const found = lookup(id, listed);
  if (!found.ok) return { steps: [], errors: [found.error] };
  if (kind === "disable" && !found.value.enabled)
    return { ...NONE, steps: [{ kind: "skip", id, reason: "already off" }] };
  if (kind === "enable" && found.value.enabled)
    return { ...NONE, steps: [{ kind: "forget", id, reason: "already on" }] };
  return { ...NONE, steps: [{ kind, id, scope: found.value.scope }] };
};

const combine = (all: readonly Steps[]): Steps => ({
  steps: all.flatMap((item) => item.steps),
  errors: all.flatMap((item) => item.errors),
});

export const switchSteps = (
  ids: readonly string[],
  listed: readonly InstalledPlugin[],
  kind: "disable" | "enable",
): Steps => combine([...new Set(ids)].map((id) => stepFor(id, listed, kind)));

const restoreStep = (plugin: SwitchedPlugin, listed: readonly InstalledPlugin[]): Step => {
  const found = listed.find((item) => item.id === plugin.id);
  if (found === undefined) return { kind: "forget", id: plugin.id, reason: "no longer installed" };
  if (found.enabled) return { kind: "forget", id: plugin.id, reason: "already on" };
  return { kind: "enable", id: plugin.id, scope: isScope(found.scope) ? found.scope : plugin.scope };
};

export const restoreSteps = (record: Switched, listed: readonly InstalledPlugin[]): Steps => ({
  steps: record.plugins.map((plugin) => restoreStep(plugin, listed)),
  errors: [],
});

export const recordAfter = (record: Switched, step: Step): Switched => {
  if (step.kind === "disable") return withPlugin(record, { id: step.id, scope: step.scope });
  if (step.kind === "enable" || step.kind === "forget") return withoutPlugin(record, step.id);
  return record;
};
