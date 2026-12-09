# Plan: core and CLI (#3)

## Layout on disk

```
~/.skllz/                      # SKLLZ_HOME overrides
  config.json                  # the single source of truth
  sources/<source>/            # one clone (or a recorded local path) per source
~/.claude/skills/<plugin>/     # apply's output; a skills-dir plugin
  .claude-plugin/plugin.json
  skills/<skill>/...           # copied from the sources
  .skllz-output.json           # marker: this folder belongs to skllz, and what was applied
```

## config.json

```json
{
  "version": 1,
  "plugin": { "name": "my-skills", "outDir": "~/.claude/skills/my-skills" },
  "sources": {
    "centaur": {
      "kind": "git",
      "url": "https://github.com/receptron/centaur",
      "ref": "main",
      "skillsDir": "skills",
      "enabled": true,
      "newSkills": "off",
      "skills": { "ui-review": { "enabled": true }, "chaff": { "enabled": false, "as": "chaff2" } },
      "lastScan": { "ui-review": "<content hash>", "chaff": "<content hash>" }
    }
  }
}
```

- `kind`: `git` (cloned under `sources/`) or `path` (a local folder, read in place, never written).
- A source's `enabled` is the switch for the whole source; a skill's own `enabled` only counts when the source is on. The tree shows a source as on, off or partial.
- `lastScan` maps each skill the last `add` / `update` saw to a content hash, so the next one can report what appeared, disappeared and changed.
- Every `on` / `off` changes the visible state of its target only: switching one skill on in a source that is off turns the source on with every other skill off.
- The schema is a zod schema and every type comes from `z.infer` (zod is the one runtime dependency this adds — to confirm in review).

## Modules

Pure (`src/core/`, no fs / git / process, each in its own file with its own test):

- `config.ts` — schema, parse with a readable error, defaults.
- `discover.ts` — a directory listing → the skills of a source (a folder with `SKILL.md`), including `skillsDir` and plugin layouts.
- `tree.ts` — config + scan → the tree with each skill's effective state and each source's on/off/partial.
- `toggle.ts` — `on` / `off` for a source or one skill; returns a new config.
- `diff.ts` — previous scan vs current → appeared, disappeared, changed (by content hash); applies `newSkills`.
- `plan.ts` — enabled skills → the apply plan: copy list, output names, collisions, and the `${CLAUDE_PLUGIN_ROOT}` references found in each copied `SKILL.md` (reported, not resolved).

Effects (`src/io/`): read/write config, list and hash a directory, `git clone` / `git pull` with a timeout, copy a tree, find the enclosing git work tree.

CLI (`src/cli.ts` + `src/commands/`): one file per command, each a thin shell that loads, calls core, writes, and prints text or `--json`. No argument parser dependency; `node:util` `parseArgs`.

## Commands

| command | does |
|---|---|
| `skllz add <git-url\|path> [--name n] [--skills-dir d]` | records the source, clones it, scans it; all its skills start on |
| `skllz list` | the tree |
| `skllz on\|off <source>[/<skill>]` | switches; nothing on disk changes until `apply` |
| `skllz update [<source>]` | `git pull`, rescan, print appeared / disappeared / changed |
| `skllz apply [--dry-run]` | build the plugin in a temp folder, then swap it into `outDir` |
| `skllz status` | sources, counts, whether the output is behind the config |

## Apply safety

- Writes only `outDir`. If `outDir` exists without `.skllz-output`, refuse: it is someone else's folder.
- Builds in a sibling temp folder and renames into place, so a failed apply leaves the previous output intact.
- If `outDir` (after resolving symlinks) is inside a git work tree, print a warning naming the repository; `--yes` silences it. (Here `~/.claude/skills` is a symlink into a dotfiles repository with uncommitted work.)
- A collision (two enabled skills with one output name) stops the apply and names both.

## Tests

- `node:test`, `test/test_*.ts`, one file per core module, normal and abnormal inputs (empty source, missing `SKILL.md`, malformed config, unknown source in `on`, collision, `newSkills` both ways).
- An end-to-end test per command against fixture sources in a temp `SKLLZ_HOME`, git sources made with `git init` in the temp folder (no network).
- Verification beyond the suite: run `add` / `off` / `apply` against a real clone of receptron/centaur with `outDir` in a temp folder, and read the produced plugin.

## Not in this PR

TUI, dependency manifest and `${CLAUDE_PLUGIN_ROOT}` resolution, installed-plugin sources, overlays, Mac app (see #3).
