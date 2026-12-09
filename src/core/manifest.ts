import { z } from "zod";
import { NAME_PATTERN, NAME_RULE } from "./names.ts";
import { describeIssues } from "./issues.ts";
import { fail, ok, type Result } from "./result.ts";

export const MANIFEST_FILE = "skill-deps.json";

const RESERVED_ROOTS: readonly string[] = [".claude-plugin", ".skllz-output.json", "skills"];
const DRIVE_LETTER = /^[A-Za-z]:/;

export const outputKey = (relative: string): string => relative.normalize("NFC").toLowerCase();

export const isFolderPath = (relative: string): boolean => relative.endsWith("/");

export const segmentsOf = (relative: string): string[] =>
  (isFolderPath(relative) ? relative.slice(0, -1) : relative).split("/");

const grammarProblem = (relative: string): string | null => {
  if (relative.includes("\\")) return "uses \\ (write / as the separator)";
  if (relative.startsWith("/")) return "is absolute";
  const segments = segmentsOf(relative);
  if (segments.some((segment) => segment === "")) return "has an empty segment";
  if (segments.some((segment) => segment === "." || segment === "..")) return "has a . or .. segment";
  if (DRIVE_LETTER.test(relative)) return "starts with a drive letter";
  if (relative.startsWith("~")) return "starts with ~";
  return null;
};

export const pathProblem = (relative: string): string | null => {
  const grammar = grammarProblem(relative);
  if (grammar !== null) return grammar;
  const [first = ""] = segmentsOf(relative);
  return RESERVED_ROOTS.includes(outputKey(first)) ? `is reserved by the output plugin (${first})` : null;
};

const pathSchema = z.string().superRefine((value, context) => {
  const problem = pathProblem(value);
  if (problem !== null) context.addIssue({ code: "custom", message: `"${value}" ${problem}` });
});

const required = z.boolean().default(true);

const fileEntrySchema = z.strictObject({ path: pathSchema, required });
const skillEntrySchema = z.strictObject({ name: z.string().regex(NAME_PATTERN, NAME_RULE), required });
const pluginEntrySchema = z.strictObject({
  name: z.string().min(1),
  source: z.string().min(1).optional(),
  version: z.string().min(1).optional(),
  required,
});
const commandEntrySchema = z.strictObject({
  name: z.string().min(1),
  package: z.string().min(1).optional(),
  version: z.string().min(1).optional(),
  required,
});

export const manifestSchema = z.strictObject({
  version: z.literal(1),
  files: z.array(fileEntrySchema).default([]),
  skills: z.array(skillEntrySchema).default([]),
  plugins: z.array(pluginEntrySchema).default([]),
  commands: z.array(commandEntrySchema).default([]),
  mentions: z.array(pathSchema).default([]),
});

export type Manifest = z.infer<typeof manifestSchema>;
export type FileEntry = z.infer<typeof fileEntrySchema>;

export const parseManifest = (value: unknown): Result<Manifest> => {
  const parsed = manifestSchema.safeParse(value);
  return parsed.success ? ok(parsed.data) : fail(describeIssues(parsed.error));
};

export const parseManifestText = (text: string): Result<Manifest> => {
  try {
    return parseManifest(JSON.parse(text));
  } catch (error) {
    return fail(`not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
};
