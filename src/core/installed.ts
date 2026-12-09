import { z } from "zod";
import { describeIssues } from "./issues.ts";
import { fail, ok, type Result } from "./result.ts";

const installedSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean(),
  scope: z.string().default("user"),
  installPath: z.string().min(1).optional(),
});

export type InstalledPlugin = z.infer<typeof installedSchema>;

export const isBuiltIn = (plugin: InstalledPlugin): boolean => plugin.installPath === undefined;

const parseListed = (value: unknown): Result<InstalledPlugin[]> => {
  const listed = z.array(installedSchema).safeParse(value);
  return listed.success ? ok(listed.data) : fail(`claude plugin list --json: ${describeIssues(listed.error)}`);
};

export const parseInstalled = (text: string): Result<InstalledPlugin[]> => {
  try {
    return parseListed(JSON.parse(text));
  } catch {
    return fail("claude plugin list --json did not print JSON");
  }
};
