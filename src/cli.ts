#!/usr/bin/env node
import { parseArgs } from "node:util";
import { add } from "./commands/add.ts";
import { apply } from "./commands/apply.ts";
import { deps } from "./commands/deps.ts";
import { importCommand } from "./commands/import.ts";
import type { Command, CommandOutput, Options } from "./commands/context.ts";
import { list } from "./commands/list.ts";
import { plugins } from "./commands/plugins.ts";
import { rename } from "./commands/rename.ts";
import { status } from "./commands/status.ts";
import { off, on } from "./commands/toggle.ts";
import { tui } from "./commands/tui.ts";
import { update } from "./commands/update.ts";
import { SkllzError, errorMessage } from "./errors.ts";
import { skllzHome } from "./io/paths.ts";
import { packageVersion } from "./version.ts";

const COMMANDS: Record<string, Command> = {
  add,
  list,
  on,
  off,
  rename,
  update,
  apply,
  status,
  plugins,
  deps,
  tui,
  import: importCommand,
};

const HELP = [
  "skllz — pick skills from many repositories and plugins, and place them in ~/.claude/skills",
  "",
  "  skllz add <git-url|path> [--name n] [--skills-dir d] [--ref branch]",
  "  skllz list                         every source and skill as a tree",
  "  skllz on|off <source>[/<skill>]    switch a whole source or one skill",
  "  skllz rename <source>/<skill> <n>  write a skill under another name (--reset: its own name again)",
  "  skllz tui                          switch sources and skills on one screen (s saves, a applies)",
  "  skllz update [<source>]            git pull, then report added / removed / changed skills",
  "  skllz apply [--dry-run] [--yes]    link the skills into ~/.claude/skills/; those that need plugin files go into ~/.claude/skills/<name>/",
  "  skllz status                       what is on, and whether the links and the plugin are up to date",
  "  skllz plugins                      what else loads: installed plugins, standalone skills, shared names",
  "  skllz plugins off|on <id>...       switch installed plugins off or on (skllz remembers what it switched off)",
  "  skllz plugins restore              switch back on what skllz switched off and is still off",
  "  skllz import plugin [<id>...]      add installed plugins' repositories as sources, then switch the plugins off",
  '  skllz import skills [<lock file>]  add what "npx skills" installed (default: its global lock) as sources',
  "  skllz deps check <skill-folder>... compare skill-deps.json with SKILL.md (exits 1 on drift)",
  "  skllz deps suggest <skill-folder>  write a first skill-deps.json (--dry-run prints it)",
  "",
  "  --json  machine-readable output     SKLLZ_HOME  where config and clones live (default ~/.skllz)",
];

const parse = (argv: string[]) =>
  parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      reset: { type: "boolean", default: false },
      name: { type: "string" },
      "skills-dir": { type: "string" },
      ref: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });

type Parsed = ReturnType<typeof parse>;

const optionsOf = ({ values }: Parsed): Options => ({
  json: values.json,
  yes: values.yes,
  dryRun: values["dry-run"],
  reset: values.reset,
  ...(values.name === undefined ? {} : { name: values.name }),
  ...(values["skills-dir"] === undefined ? {} : { skillsDir: values["skills-dir"] }),
  ...(values.ref === undefined ? {} : { ref: values.ref }),
});

const print = (result: CommandOutput, json: boolean): void => {
  if (result.failed === true) process.exitCode = 1;
  if (json) {
    console.log(
      JSON.stringify(
        { ...((typeof result.data === "object" && result.data) || {}), warnings: result.warnings, notes: result.notes },
        null,
        2,
      ),
    );
    return;
  }
  result.lines.forEach((line) => console.log(line));
  result.warnings.forEach((warning) => console.error(`warning: ${warning}`));
  result.notes.forEach((note) => console.error(`note: ${note}`));
};

const run = async (parsed: Parsed): Promise<void> => {
  const [name, ...args] = parsed.positionals;
  const json = parsed.values.json;
  if (parsed.values.version)
    return console.log(json ? JSON.stringify({ version: packageVersion() }) : packageVersion());
  if (parsed.values.help || name === undefined)
    return console.log(json ? JSON.stringify({ usage: HELP }, null, 2) : HELP.join("\n"));
  const command = COMMANDS[name];
  if (command === undefined) throw new SkllzError(`unknown command "${name}"; run "skllz --help"`);
  print(await command({ home: skllzHome(), options: optionsOf(parsed) }, args), parsed.values.json);
};

const report = (error: unknown, json: boolean): void => {
  const message = error instanceof SkllzError ? error.message : `unexpected error: ${errorMessage(error)}`;
  if (json) console.log(JSON.stringify({ error: message }, null, 2));
  else console.error(`skllz: ${message}`);
  process.exitCode = 1;
};

const main = async (argv: string[]): Promise<void> => {
  const json = argv.includes("--json");
  try {
    await run(parse(argv));
  } catch (error) {
    report(error, json);
  }
};

await main(process.argv.slice(2));
