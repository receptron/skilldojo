# Plan: skill dependencies (#7)

The contract is `docs/spec/skill-deps.md`. This plan is how skllz implements it, in two PRs:

1. **apply resolves dependencies** (this branch): manifests are read, required skills are pulled in, declared files are copied, conflicts and missing entries are reported, and `status` sees dependency changes.
2. **`skllz deps check` / `skllz deps suggest`** (next PR): the drift check and the first-manifest writer. They reuse the reference extractor and the coverage rule from PR 1.

They are split because each can be merged or reverted alone: PR 1 changes what `apply` writes; PR 2 adds two read-only commands for skill authors.

## Pipeline (PR 1)

`apply`, `apply --dry-run`, `status` and `list` all build the plan the same way:

1. **Scan** (io): every skill **discovered** in every source that is on, not only the skills that are on, because an off skill can be pulled in. Each scanned skill carries its folder, hash, `SKILL.md` text, its **plugin root** (pure: the nearest folder at or above the skill's folder holding `.claude-plugin/plugin.json`, else the source root, computed from the file listing the scan already has), and its manifest text (`skill-deps.json` in the skill folder) if any.
2. **Manifests** (core): per skill, the configuration entry `sources.<s>.dependencies.<skill>` if present, else the shipped file, else none. Parsed with one strict zod schema; a malformed shipped manifest is an error for that skill. The configuration entry is part of the config schema, so an invalid one fails `loadConfig` like any other config error.
3. **Closure** (core): from the skills that are on, follow required `skills` entries transitively within the source; record each pulled-in skill with the skills that pulled it in. Optional entries naming an off or unknown skill are warnings. A required entry naming an unknown skill is an error. Never writes the config.
4. **Declared files** (io): for every skill in the closure, each `files` entry is checked on disk under its plugin root with `lstat` on every segment: absent, or a symbolic link on or under it, is **missing**; a folder entry is expanded to the regular files it contains, each hashed. A plain entry that names a folder (no trailing `/`) is missing too (the source does not hold a file there).
5. **Commands** (io): each `commands` name looked up on `PATH` (with `PATHEXT` on Windows).
6. **Plan** (core): skill copies (on and pulled-in, with `as`), file copies, the node set and its conflicts, errors, warnings, notes, and references not covered by any entry.

## Core modules (pure, each with its own test file)

- `core/manifest.ts` — zod schema for version 1 (strict objects, defaults), the path grammar, reserved paths, and `outputKey` (NFC then `toLowerCase()`).
- `core/plugin-root.ts` — plugin root from a file listing and a skill folder.
- `core/references.ts` — the reference grammar (replaces `pluginRootReferences`) and the coverage rule (`files`, `mentions`, `skills/<name>/`, folder prefix on a segment boundary; a reference without the trailing `/` to a folder is covered by that folder entry).
- `core/closure.ts` — transitive pull-in.
- `core/nodes.ts` — the plan as folder and file nodes; conflicts are any shared `outputKey` other than the two permitted overlaps (same folder; same file from the same source path).
- `core/plan.ts` — composes the above into the `ApplyPlan`; gains `files`, `pulled`, `errors`, `notes`.
- `core/output.ts` — the applied record gains `files` (`to`, `source`, `path`, `hash`) and `pulled` (`source`, `skill`, `by`), both defaulting to empty so a record written by 0.1 still parses; the fingerprint includes them.

## Effects

- `io/scan.ts` — scans every discovered skill, reads `skill-deps.json`, computes the plugin root.
- `io/declared.ts` — the `lstat` walk and folder expansion for `files` entries.
- `io/path-lookup.ts` — command lookup on `PATH`.
- `io/output.ts` — copies declared files into staging at their path relative to the output plugin, after the skill folders.

## Commands

- `apply`: errors (missing required file or skill, malformed manifest) and conflicts stop it before anything is written, all listed at once. Warnings and notes as today; `--yes` hides them.
- `status`: errors are shown as warnings (status never fails on them); `up to date` now also covers dependency files and pulled-in skills.
- `list`: pulled-in skills are shown under their source as `[+] <skill>  <- needed by <skill>, ...`.

## Decided here (spec left them open, round 7 notes on #9)

- A `files` entry without `/` that names a folder in the source counts as **missing** (the spec's "what the source holds" category), not malformed.
- A reference to a folder written without the trailing `/` is covered by the folder entry for it.

## Tests

- One test file per core module, normal and abnormal inputs: every path-rule violation, every reserved path in other cases, NFC versus decomposed forms, cycles and diamonds in the closure, a required skill that does not exist, every delimiter of the reference grammar, each of the two permitted overlaps and the conflicts next to them (file vs file, file vs folder, file vs empty folder, file as ancestor).
- CLI tests against fixture sources: a pulled-in skill is copied and listed; a declared file and a declared folder land at the same relative path; a missing required file stops `apply` and writes nothing; a symbolic link in a declared folder counts as missing; a marketplace layout resolves files against the plugin's own root; editing a declared file upstream makes `status` stale; a record from 0.1 still reads as up to date when nothing has dependencies.
- Verification beyond the suite: run against a real clone of receptron/centaur with manifests written in the config for `ui-review`, `ever-better` and `mortal`, and read the produced plugin.

## Not in this PR

- `deps check` / `deps suggest` (PR 2).
- Reading installed plugins (#6); until then every `plugins` entry is reported as not checked.
- Symbolic links inside a skill's own folder are copied by `fs.cp` as they are today; whether to refuse them like declared files is a separate question.

## PR 2: `deps check` / `deps suggest`

Both take skill folders on disk, need no skllz configuration and take no lock: they are for skill authors and their CI.

- **Locate** (io): the folder must hold `SKILL.md`. The source is its git work tree (`git rev-parse --show-toplevel`); a folder outside git is refused with that reason. The file listing gives the plugin root (`pluginRootOf`, as `apply`) and the sibling skills (discovery with the folder's parent as skills folder). The folder name is the skill's name.
- **Drift** (core, pure): manifest text, `SKILL.md` text, siblings and the facts about `files` / `mentions` paths (gathered by `inspectEntries`, so a symbolic link counts as missing, as on `apply`) → errors and suggestions. Errors: malformed manifest; an uncovered reference (no manifest: every reference); a `files` or `mentions` path missing; a `skills` entry naming no sibling. Suggestions: `/<name>` of a sibling, other than the skill itself, that no `skills` entry names. Any error exits 1.
- **Mentions** (core, pure): `/<name>` after start of line, whitespace or an opening quote/bracket, not followed by `/`, trailing `.` stripped, counted only for sibling names.
- **Suggest** (core, pure): references → `files` (`skills/<name>/...` → `skills`, required), sibling mentions → `skills`, optional; a reference breaking the path rules is reported and left out. Written with `wx`, so an existing `skill-deps.json` is never replaced; `--dry-run` prints it instead.
- **Exit status**: `CommandOutput.failed` makes the CLI exit 1 after printing.
- A reference into the skill's own folder (`skills/<self>/...`) is treated as the spec says (covered only by a `skills` entry naming it); raised for review rather than changed here.
