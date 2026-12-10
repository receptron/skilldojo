import { z } from "zod";
import { describeIssues } from "./issues.ts";
import { layoutSchema } from "./layout.ts";
import { manifestSchema } from "./manifest.ts";
import { NAME_PATTERN, NAME_RULE } from "./names.ts";
import { fail, ok, type Result } from "./result.ts";

const nameSchema = z.string().regex(NAME_PATTERN, NAME_RULE);

export const skillSettingSchema = z.object({ enabled: z.boolean(), as: nameSchema.optional() });

export const sourceSchema = z.object({
  kind: z.enum(["git", "path"]),
  location: z.string().min(1),
  ref: z.string().min(1).optional(),
  skillsDir: z.string(),
  enabled: z.boolean().default(true),
  newSkills: z.enum(["on", "off"]).default("off"),
  skills: z.record(nameSchema, skillSettingSchema).default({}),
  lastScan: z.record(nameSchema, z.string()).default({}),
  dependencies: z.record(nameSchema, manifestSchema).optional(),
});

export const configSchema = z.object({
  version: z.literal(1),
  plugin: z.object({ name: nameSchema, outDir: z.string().min(1), layout: layoutSchema.default("links") }),
  sources: z.record(nameSchema, sourceSchema).default({}),
});

export type Config = z.infer<typeof configSchema>;
export type Source = z.infer<typeof sourceSchema>;

export const DEFAULT_PLUGIN_NAME = "my-skills";

export const defaultConfig = (): Config => ({
  version: 1,
  plugin: { name: DEFAULT_PLUGIN_NAME, outDir: `~/.claude/skills/${DEFAULT_PLUGIN_NAME}`, layout: "links" },
  sources: {},
});

export const parseConfig = (value: unknown): Result<Config> => {
  const parsed = configSchema.safeParse(value);
  return parsed.success ? ok(parsed.data) : fail(describeIssues(parsed.error));
};

export const withSource = (config: Config, name: string, source: Source): Config => ({
  ...config,
  sources: { ...config.sources, [name]: source },
});
