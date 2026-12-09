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
  plugins: z
    .array(z.strictObject({ id: z.string().regex(PLUGIN_ID), scope: z.string().refine(isScope) }))
    .refine((plugins) => new Set(plugins.map(({ id, scope }) => `${id} ${scope}`)).size === plugins.length, {
      message: "the same plugin and scope is recorded twice",
    }),
});

export type Switched = z.infer<typeof switchedSchema>;
export type SwitchedPlugin = Switched["plugins"][number];

export const emptySwitched = (): Switched => ({ version: 1, plugins: [] });

export const parseSwitched = (value: unknown): Result<Switched> => {
  const parsed = switchedSchema.safeParse(value);
  return parsed.success ? ok(parsed.data) : fail(describeIssues(parsed.error));
};

const samePlace = (a: SwitchedPlugin, b: SwitchedPlugin): boolean => a.id === b.id && a.scope === b.scope;

export const withPlugin = (record: Switched, plugin: SwitchedPlugin): Switched => ({
  version: 1,
  plugins: [...record.plugins.filter((item) => !samePlace(item, plugin)), plugin],
});

export const withoutPlugin = (record: Switched, plugin: SwitchedPlugin): Switched => ({
  version: 1,
  plugins: record.plugins.filter((item) => !samePlace(item, plugin)),
});

export type Step =
  | { kind: "disable" | "enable"; id: string; scope: string }
  | { kind: "forget"; id: string; scope: string; reason: string }
  | { kind: "skip"; id: string; scope: string; reason: string };

export type Steps = { steps: Step[]; errors: string[] };

export type SwitchStep = Extract<Step, { kind: "disable" | "enable" }>;

export const isSwitch = (step: Step): step is SwitchStep => step.kind === "disable" || step.kind === "enable";

const lookup = (id: string, listed: readonly InstalledPlugin[]): Result<InstalledPlugin[]> => {
  if (!isPluginId(id)) return fail(`"${id}" is not a plugin id (<name>@<marketplace>)`);
  const found = listed.filter((plugin) => plugin.id === id);
  if (found.length === 0) return fail(`${id} is not installed`);
  const odd = found.find((plugin) => !isScope(plugin.scope));
  return odd === undefined ? ok(found) : fail(`${id} has scope "${odd.scope}", which skllz does not switch`);
};

const stepIn = (plugin: InstalledPlugin, kind: "disable" | "enable"): Step => {
  const place = { id: plugin.id, scope: plugin.scope };
  if (kind === "disable" && !plugin.enabled) return { kind: "skip", ...place, reason: "already off" };
  if (kind === "enable" && plugin.enabled) return { kind: "forget", ...place, reason: "already on" };
  return { kind, ...place };
};

const stepsFor = (id: string, listed: readonly InstalledPlugin[], kind: "disable" | "enable"): Steps => {
  const found = lookup(id, listed);
  return found.ok
    ? { steps: found.value.map((plugin) => stepIn(plugin, kind)), errors: [] }
    : { steps: [], errors: [found.error] };
};

const combine = (all: readonly Steps[]): Steps => ({
  steps: all.flatMap((item) => item.steps),
  errors: all.flatMap((item) => item.errors),
});

export const switchSteps = (
  ids: readonly string[],
  listed: readonly InstalledPlugin[],
  kind: "disable" | "enable",
): Steps => combine([...new Set(ids)].map((id) => stepsFor(id, listed, kind)));

const restoreStep = (plugin: SwitchedPlugin, listed: readonly InstalledPlugin[]): Step => {
  const found = listed.find((item) => samePlace(item, plugin));
  if (found === undefined) return { kind: "forget", ...plugin, reason: `no longer installed in scope ${plugin.scope}` };
  if (found.enabled) return { kind: "forget", ...plugin, reason: "already on" };
  return { kind: "enable", ...plugin };
};

export const restoreSteps = (record: Switched, listed: readonly InstalledPlugin[]): Steps => ({
  steps: record.plugins.map((plugin) => restoreStep(plugin, listed)),
  errors: [],
});

export const recordAfter = (record: Switched, step: Step): Switched => {
  if (step.kind === "disable") return withPlugin(record, { id: step.id, scope: step.scope });
  if (step.kind === "enable" || step.kind === "forget")
    return withoutPlugin(record, { id: step.id, scope: step.scope });
  return record;
};
