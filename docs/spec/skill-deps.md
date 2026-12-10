# Spec: skill dependencies (`skill-deps.json`), version 1

Status: agreed for #7. Nothing here is implemented yet.

## Why

A skill is a folder with a `SKILL.md`, but many skills are not self-contained. Most skills of receptron/centaur, for example, reach outside their own folder:

| skill | needs | kind |
|---|---|---|
| `ui-review` | `${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md` | a file of its plugin |
| `ever-better` | `${CLAUDE_PLUGIN_ROOT}/tools/ever-better/src/cli.ts` and the rest of that folder | a folder of its plugin |
| `mortal` | `${CLAUDE_PLUGIN_ROOT}/skills/godmode/SKILL.md` | another skill of the same plugin |
| `godmode` | `/ui-review`, `/refactor-safely`, `/gatecrasher:review` | other skills; another plugin |
| `codex-cross-review` | `codex exec` | a command on the PATH |
| `chaff` | `npx chaffjs@1.0.0` | an npm package run through npx |

Inside the plugin all of this works, because the plugin travels whole. Lifted out alone — by skllz, by Vercel's `skills`, or by copying the folder — the skill keeps its instructions and loses what they point at. Neither Claude Code nor the Agent Skills format records these needs, so no tool can carry them along.

`skill-deps.json` records them, in a form a tool can act on and a CI job can keep honest.

## Where it lives

```
skills/ui-review/
  SKILL.md
  skill-deps.json      <- this file
```

One file per skill, next to its `SKILL.md`. It is optional: a skill without it is treated as having no declared dependencies.

A skllz user can supply the same content for a source that does not ship it, in the skllz configuration (see [Declaring for someone else's skill](#declaring-for-someone-elses-skill)).

## Format

```json
{
  "version": 1,
  "files": [
    { "path": "docs/ui-design.md" },
    { "path": "tools/ever-better/", "required": true }
  ],
  "skills": [
    { "name": "godmode", "required": false }
  ],
  "plugins": [
    { "name": "gatecrasher", "source": "https://github.com/receptron/gatecrasher", "required": false }
  ],
  "commands": [
    { "name": "codex", "required": true },
    { "name": "npx", "package": "chaffjs", "version": "1.0.0", "required": true }
  ],
  "mentions": ["docs/codex-cli.md"]
}
```

Every list is optional and defaults to empty. Unknown top-level keys are an error, so a typo cannot silently drop a dependency.

### `version` (required)

The integer `1`. A tool that does not know the version refuses the file instead of guessing.

### `files`

Files and folders **of the same plugin** (the same source repository) the skill reads or runs.

| field | type | default | meaning |
|---|---|---|---|
| `path` | string | — | Relative to the plugin root, the folder `${CLAUDE_PLUGIN_ROOT}` points at. A path ending in `/` is a folder, taken whole. |
| `required` | boolean | `true` | Whether the skill fails without it. See [Required](#required-what-it-changes). |

The **plugin root** is the folder `${CLAUDE_PLUGIN_ROOT}` pointed at while the skill lived in its plugin: the nearest folder at or above the skill's folder, inside the source, that holds `.claude-plugin/plugin.json`; if there is none, the root of the source. For a marketplace (`--skills-dir plugins/frontend-design/skills`) that is `plugins/frontend-design`, not the repository root. `files` and `mentions` paths are relative to it; `files` are copied to the same path relative to the output plugin, `mentions` never are.

Path rules, checked before anything is read:

- one or more non-empty segments joined by `/` (also on Windows), optionally followed by a single `/` that marks a folder; no `.` or `..` segment, no leading `/`, no drive letter, no `~`, no `\`;
- not a **reserved path** of the output plugin: `.claude-plugin`, `.skllz-output.json`, `skills`, or anything under them, compared as [output paths](#conflicts) are (so `Skills/x` and `.CLAUDE-PLUGIN/plugin.json` are reserved too). A skill's own folder is copied by the skill, never by a `files` entry.

A path that breaks one of these rules is a **malformed manifest**, whatever is in the source.

What the source holds is checked separately. A path that does not exist, or where a **symbolic link** is the path itself, a folder on the way to it, or (for a folder entry) anything inside it, counts as **missing**, and follows [Required](#required-what-it-changes). Only regular files and folders are ever copied.

### `skills`

Other skills **of the same source** this skill invokes or reads.

| field | type | default | meaning |
|---|---|---|---|
| `name` | string | — | The skill's folder name in the source: one segment matching skllz's skill-name rule (`[A-Za-z0-9][A-Za-z0-9._-]*`), so never a path. It is looked up among the skills skllz discovered in the source, never joined onto a folder; a name that is not among them is a missing skill. |
| `required` | boolean | `true` | Whether the skill fails without it. |

### `plugins`

Other Claude Code plugins the skill invokes (`/gatecrasher:review`).

| field | type | default | meaning |
|---|---|---|---|
| `name` | string | — | The plugin name, as in `<name>:<skill>`. |
| `source` | string | — | Where to get it: a git URL, or `<plugin>@<marketplace>`. Shown to the user; never fetched automatically. |
| `version` | string | — | A semver range the skill was written against. Informational. |
| `required` | boolean | `true` | |

### `commands`

Programs the skill runs from the shell.

| field | type | default | meaning |
|---|---|---|---|
| `name` | string | — | The program looked up on the PATH: `codex`, `gh`, `npx`. |
| `package` | string | — | For `npx` / `pnpm dlx` / `uvx`: the package it runs. |
| `version` | string | — | The exact version or range the skill pins. |
| `required` | boolean | `true` | |

### `mentions`

Paths that appear in `SKILL.md` as `${CLAUDE_PLUGIN_ROOT}/...` but are **not** needed to run the skill: further reading, a link for the human. Listing them here keeps the drift check quiet without copying them. Same path rules as `files`.

## What a tool does with it

The rules below are what skllz implements; another tool is free to implement any subset, but must not treat an unknown version as version 1.

### Required: what it changes

skllz can supply files and skills, so for those a missing required entry stops `apply`. It cannot supply plugins or commands, so for those `required` only changes how loudly it is reported; `apply` goes on either way.

| list | required, missing | optional, missing |
|---|---|---|
| `files` | error: `apply` stops, naming skill and path | warning; the entry is skipped |
| `skills` | pulled in (below); error if the skill does not exist in the source | warning if the skill does not exist, or is off while no skill that is on is written under its name |
| `plugins` | warning naming `source` | note |
| `commands` | warning | note |
| `mentions` | (no `required` field) a missing path is ignored by `apply` and `status`, never copied, and an error only for [`deps check`](#drift-check-skllz-deps-check-skill-folder). A path that breaks the path rules still makes the manifest malformed | |

"Missing" for a file includes a path that contains a symbolic link. Warnings and notes are reported by `apply`, `apply --dry-run` and `status` like every other warning, and are hidden by `apply --yes`.

### On `apply`

The plan is computed from the configuration and the sources every time; dependency resolution **never changes the configuration** (no `enabled`, no `as` is written).

1. **skills** — starting from the skills that are on, every required `skills` entry is followed, **transitively**: a pulled-in skill's own manifest is applied too, and a cycle simply ends where a skill is already in the plan. A skill that is off but required is **pulled in**: copied as if it were on, under its configured `as` if it has one. `list` and `status` show it as pulled in by the skill that needs it (`[+] godmode  <- needed by mortal`), computed the same way; switching the dependent skill off makes it disappear again.
2. **files** — for every skill in the plan, each `files` entry is copied into the output plugin **at the same relative path** (`docs/ui-design.md` -> `<output>/docs/ui-design.md`), so `${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md` resolves inside the new plugin exactly as it did inside the old one. Entries from several skills of one source are merged, and a file is copied once however many entries cover it.
3. **plugins** — compared with the plugins Claude Code has installed and enabled. Until skllz can read those (#6), presence is not checked: a required entry is still a warning and an optional one a note, as in the table, each naming `source` and saying it was not checked. skllz never installs a plugin.
4. **commands** — looked up on the PATH, the way the shell would. For `npx`-style entries only the runner (`npx`) is looked up; skllz does not download the package.

### Conflicts

- **One output path, two things.** Every path in the output plugin (skill folders `skills/<name>/`, dependency files, the reserved paths) is compared after Unicode NFC normalisation followed by the locale-independent Unicode lowercase mapping (JavaScript's `toLowerCase()`), so `Docs/Guide.md` and `docs/guide.md`, or skills named `Review` and `review`, are one path, as they are on macOS and Windows. The plan is a set of **nodes**, each a folder or a file: every skill folder, every folder entry (even an empty one), every file it contains, every file entry, and every folder on the way to any of them. Only two overlaps are permitted:

  1. the same **folder** produced by several entries or skills;
  2. the same **file** produced from the same source and the same path (it is copied once).

  Any other two nodes that share a normalised path are a conflict: two different files, or a file and a folder (`docs` as a file next to `docs/guide.md`, or next to an empty folder entry `docs/`). A conflict stops `apply`, naming both, like a skill name collision, and is decided on the plan, before anything is copied. The rule lists what is allowed rather than what is forbidden on purpose: a shape nobody thought of is a conflict, not a silent overwrite. Version 1 has no renaming for files; turn one of the skills off.
- **A file path that equals a skill folder** cannot happen: `skills/` is reserved.
- **A pulled-in skill whose name collides** is a normal skill name collision.
- A skill renamed with `as` keeps its files, but nothing that points at it by its old name is rewritten. `apply` warns, naming both skills, for every copied skill that names a renamed skill in its `skills` list or reads `${CLAUDE_PLUGIN_ROOT}/skills/<old-name>/...`. `deps check` does not know about `as` (it is a skllz setting, not part of the source), so it does not report this.

### Recognising a reference

A **reference** in `SKILL.md` is the text `${CLAUDE_PLUGIN_ROOT}/` followed by a path: every character up to the first whitespace, quote (`"` `'` `` ` ``), `)`, `]`, `>`, `,` or `;`, with any trailing `.` or `:` removed. Nothing else is a reference: `${CLAUDE_PLUGIN_ROOT}` with no `/` after it, a bare relative path, or a path with `\`.

A reference under `skills/<name>/`, where `<name>` follows the same rule as a `skills` entry's `name` (another skill's folder, as in `mortal` reading `skills/godmode/SKILL.md`) is **covered** by a `skills` entry naming `<name>`: the skill is copied to that very folder of the output plugin, unless it is renamed with `as` (then `apply` warns, see [Conflicts](#conflicts)). Any other reference is **covered** when it equals a `files` or `mentions` path, or lies inside a folder entry: the folder path (which ends in `/`) is a prefix of it, so `tools/foo/` covers `tools/foo/bar` and `tools/foo/` itself but not `tools/foobar`. A reference that ends in `/` is covered only by a folder entry for the same folder or one above it.

### Drift check: `skllz deps check <skill-folder>...`

Compares the manifest with `SKILL.md` and exits non-zero on any of:

- a reference in `SKILL.md` that is not covered;
- a `files` or `mentions` entry whose path does not exist in the source;
- a `skills` entry naming a skill that does not exist in the source;
- a malformed manifest.

It is meant for a skill repository's CI, so a skill cannot start needing a file without saying so. Mentions of a sibling skill written as `/<name>` that no `skills` entry names are printed as `suggestion:` lines and never change the exit status: prose mentions skills too often for a check to be reliable. Commands are not scanned for.

### `skllz deps suggest <skill-folder>`

Writes a first `skill-deps.json` from what it finds: every reference that obeys the path rules into `files` (a reference ending in `/` as a folder entry; one that breaks a rule, such as `../outside`, is reported and left out), every reference under `skills/<name>/` into `skills` as required, and every `/<name>` that matches a sibling skill into `skills` as optional. The author then moves reading material to `mentions` and marks what is optional.

## Declaring for someone else's skill

When a source does not ship manifests, the skllz user can write them in the configuration:

```json
"sources": {
  "centaur": {
    "dependencies": {
      "ui-review": { "version": 1, "files": [{ "path": "docs/ui-design.md" }] }
    }
  }
}
```

Precedence, per skill: the configuration entry replaces the shipped `skill-deps.json` entirely (no merging, so what applies is always one readable object). `status` says which one is in effect. The entry is validated by the same rules as the file; an invalid one is a configuration error, never silently dropped.

## What skllz keeps

`.skllz-output.json` is skllz's own file, and its exact layout is not part of this spec. What it must hold: so that `status` can tell whether the plugin is up to date, the record lists, besides each copied skill, each copied dependency file with its source, its path and the hash of its content, and each pulled-in skill with the skill that pulled it in. A change upstream to a copied file then makes `status` say the plugin is behind, as a changed skill does.

## Examples

`skills/ui-review/skill-deps.json`:

```json
{ "version": 1, "files": [{ "path": "docs/ui-design.md" }] }
```

`skills/ever-better/skill-deps.json`:

```json
{ "version": 1, "files": [{ "path": "tools/ever-better/" }], "commands": [{ "name": "node" }] }
```

`skills/mortal/skill-deps.json`:

```json
{ "version": 1, "skills": [{ "name": "godmode" }] }
```

`skills/codex-cross-review/skill-deps.json`:

```json
{
  "version": 1,
  "commands": [{ "name": "codex" }, { "name": "gh" }],
  "mentions": ["docs/codex-cli.md"]
}
```

## Machine-readable schema

A JSON Schema for version 1 will be published at `schema/skill-deps.v1.json` in this repository, so editors can validate the file; skllz validates with the same rules.

## Decisions

Settled while this spec was a draft; change them here, with the reason, if they turn out wrong.

1. **The file is `skill-deps.json`.** It says what it is and is unlikely to clash with another tool's file. If Agent Skills adopts a convention for the same information, skllz follows it and reads this name as well.
2. **`required` defaults to `true`, in every list that has it** (`files`, `skills`, `plugins`, `commands`; `mentions` has none). A forgotten `required` then errs on the loud side: a missing file or skill stops `apply`, and a missing plugin or command is a warning rather than a note (see [Required](#required-what-it-changes)). Only what a skill can do without is written `"required": false`.
3. **Version 1 has no skill dependencies across sources.** `skills` names skills of the same source only. A skill that needs a skill of another plugin says so with a `plugins` entry; a cross-source `skills` entry can be added in a later version if it is asked for.
