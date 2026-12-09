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
| `required` | boolean | `true` | Whether the skill fails without it. |

Path rules, checked before anything is read:

- relative, with `/` as the separator (also on Windows);
- no `..` segment, no leading `/`, no drive letter, no `~`;
- after resolving symbolic links, inside the plugin root;
- must exist in the source. A missing required file is an error; a missing optional one a warning.

### `skills`

Other skills **of the same source** this skill invokes or reads.

| field | type | default | meaning |
|---|---|---|---|
| `name` | string | — | The skill's folder name in the source. |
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

### On `apply`

For every skill that is on:

1. **files** — each `files` entry is copied into the output plugin **at the same relative path** (`docs/ui-design.md` -> `<output>/docs/ui-design.md`), so `${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md` resolves inside the new plugin exactly as it did inside the old one. Entries from several skills are merged; the same path declared twice from the same source is copied once.
2. **skills** — a required skill that is off is **pulled in**: copied as if it were on, and shown in `list` as pulled in by the skill that needs it (`[+] godmode  <- needed by mortal`). An optional one that is off produces a warning only.
3. **plugins** — compared with the installed and enabled plugins (#6). A required plugin that is not installed is a warning naming `source`; skllz never installs it.
4. **commands** — looked up on the PATH. A required command that is missing is a warning. For `npx`-style entries skllz does not download the package.

### Conflicts

- **The same output path from two sources with different content** (two plugins both ship `docs/guide.md`) stops `apply` and names both, like a skill name collision. Version 1 has no renaming for files; turn one of the skills off.
- **A pulled-in skill whose name collides** is a normal skill name collision.
- A skill renamed with `as` keeps its files; but references to it written as `/old-name` in other skills are not rewritten. `apply` warns when a renamed skill is named in another copied skill's `skills` list.

### Drift check: `skllz deps check <skill-folder>...`

Compares the manifest with `SKILL.md` and exits non-zero on any of:

- a `${CLAUDE_PLUGIN_ROOT}/<path>` in `SKILL.md` that is covered by neither `files` (as the path itself, or under a folder entry) nor `mentions`;
- a `files` or `mentions` entry whose path does not exist in the source;
- a `skills` entry naming a skill that does not exist in the source;
- a malformed manifest.

It is meant for a skill repository's CI, so a skill cannot start needing a file without saying so. References to skills written as `/name` and to commands are reported as **suggestions**, not failures: prose mentions them too often for a check to be reliable.

### `skllz deps suggest <skill-folder>`

Writes a first `skill-deps.json` from what it finds: every `${CLAUDE_PLUGIN_ROOT}/...` path into `files`, every `/<name>` that matches a sibling skill into `skills` as optional. The author then moves reading material to `mentions` and marks what is optional.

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

Precedence, per skill: the configuration entry replaces the shipped `skill-deps.json` entirely (no merging, so what applies is always one readable object). `status` says which one is in effect.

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
2. **`required` defaults to `true`, in every list.** A forgotten `required` then fails loudly (`apply` stops on a missing file) instead of quietly producing a skill that does not work. Only what a skill can do without is written `"required": false`.
3. **Version 1 has no skill dependencies across sources.** `skills` names skills of the same source only. A skill that needs a skill of another plugin says so with a `plugins` entry; a cross-source `skills` entry can be added in a later version if it is asked for.
