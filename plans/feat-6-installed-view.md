# #6 part 1: show what else loads, and report shared names

Issue #6 in two PRs (decided with the user): this one is read-only; `skllz plugin off/on/restore` follows.

## Where it shows

`claude plugin list --json` takes several seconds per call on a real machine, which would make every `status` slow. Decided with the user: a new command **`skllz plugins`** shows everything below and calls `claude`; plain **`status`** stays fast, does not call `claude`, and only warns about names shared with standalone skills and skills-dir plugins (a folder scan). Part 2's switches can live under the same command (`skllz plugins off|on|restore`).

## What `skllz plugins` shows

- **Installed plugins**, from `claude plugin list --json` (Claude Code resolves user / project / local scope itself, so skllz does not re-implement it). One line each: on/off, id, scope, skill count. Built-in plugins (no install folder) are listed under their own heading with on/off only. If `claude` is missing or fails, `plugins` says so in a warning and goes on.
- **Standalone skills** in `<claude config>/skills/` (`CLAUDE_CONFIG_DIR`, else `~/.claude`): a count in the text output, every one with its origin in `--json`. Origin is only what is certain: a symbolic link and its target, or a plain folder. skllz's own output and its working folders are skipped. A folder there holding `.claude-plugin/plugin.json` is a skills-dir plugin and its skills are counted as that plugin's.
- **Shared names**: a skill skllz will write whose name also loads from an enabled installed plugin, another skills-dir plugin, or a standalone folder is a warning naming both and the command that removes one (`claude plugin disable <id>`, or `skllz off <source>/<skill>`). Names compare like output paths (NFC, lowercase). Disabled plugins do not load, so they never clash.

## Modules

- `core/installed.ts` (pure): zod schema for one `claude plugin list --json` entry (unknown keys allowed: it is Claude Code's format), parse.
- `core/loaded.ts` (pure): the view and the shared-name warnings from the copies, the installed plugins with their skills, and the standalone folders.
- `io/claude.ts`: runs `claude plugin list --json` with a timeout (through the shell on Windows, where `claude` is a `.cmd`; the arguments are fixed).
- `io/loaded.ts`: skill names of each installed plugin (`<installPath>/skills/<name>/SKILL.md`), and the scan of the standalone folder. Read only: nothing there is moved or removed.

## Tests

- Pure: parse (good, missing fields, extra fields, not JSON); shared names in every direction, disabled plugins ignored, case/NFC, built-ins skipped.
- io: a fake config folder with a plain skill, a linked skill, a skills-dir plugin, skllz's own output and its working folders.
- CLI: `plugins` with a fake `claude` on PATH (skipped on Windows), and with no `claude` at all; `status` warns about a standalone skill of the same name without calling `claude`.

## Not in this PR

- `skllz plugin off/on/restore` (part 2).
- Reading the `skills` CLI lock file: its format could not be checked on this machine, so origin stays link / folder.
- A plugin whose `plugin.json` names custom skill paths: only `skills/` is read.
