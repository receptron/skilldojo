export type Options = {
  json: boolean;
  yes: boolean;
  dryRun: boolean;
  reset: boolean;
  name?: string;
  skillsDir?: string;
  ref?: string;
};

export type Context = { home: string; options: Options };

export type CommandOutput = { data: unknown; lines: string[]; warnings: string[]; notes: string[]; failed?: boolean };

export type Command = (context: Context, args: readonly string[]) => Promise<CommandOutput>;

export const output = (
  data: unknown,
  lines: string[],
  warnings: string[] = [],
  notes: string[] = [],
): CommandOutput => ({
  data,
  lines,
  warnings,
  notes,
});
