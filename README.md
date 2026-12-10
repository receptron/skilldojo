# skllz

**Pick the skills you want from many repositories and Claude Code plugins, switch them on and off one at a time, keep following upstream, and place the result in `~/.claude/skills`, next to your own.**

```sh
npx skllz add https://github.com/receptron/centaur   # clone a source; every skill starts on
npx skllz off centaur                                # the whole source off...
npx skllz on centaur/ui-review centaur/issue-draft   # ...then only the two you want
npx skllz apply                                      # link them into ~/.claude/skills/
```

The next Claude Code session loads exactly those two skills, under their own names. A skill that reads files through `${CLAUDE_PLUGIN_ROOT}` goes into a plugin of your own instead, `my-skills@skills-dir`. Requires Node 24 or later and git.

For a walkthrough with real repositories, and a comparison with Claude Code plugins and Vercel's `skills`, read the [guide](docs/guide.md).

> Status: early. The CLI below works and is tested on Linux, macOS and Windows. A full-screen tree view is next; see [Roadmap](#roadmap).

## Why this exists

Agent skills are folders with a `SKILL.md`. They have become easy to write and easy to share, so most people who use Claude Code now want skills from **several** places at once: a plugin from one team, a repository of skills from another, and their own. There are two ways to install them today, and each one stops short in a different place.

### How Claude Code loads skills

Claude Code reads skills from three places:

| where | example | listed as |
|---|---|---|
| your own folder | `~/.claude/skills/<skill>/SKILL.md` | `<skill>` |
| the project | `.claude/skills/<skill>/SKILL.md` | `<skill>` |
| a plugin | installed with `/plugin install` or `claude plugin install` | `<plugin>:<skill>` |

A **plugin** bundles skills with whatever they need: scripts, reference docs, hooks, agents. A skill finds those files through `${CLAUDE_PLUGIN_ROOT}`, the plugin's own folder. Claude Code copies an installed plugin into `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` and keeps it updated as a unit.

That is the strength of plugins: a skill and the files it depends on travel together. It is also the problem:

- **A plugin is all or nothing.** Enabling it loads every skill it ships. `claude plugin enable` and `disable` work on the whole plugin.
- **There is no per-skill switch for plugin skills.** The `skillOverrides` setting does not reach them. A permission rule `Skill(name)` can deny calling a skill, but the skill is still listed, and its description still takes room in every session's context.
- **Duplicates pile up.** If your own `~/.claude/skills` has a `codex-review` and a plugin ships `codex-review` too, both are loaded, under two names.

This is a known gap; people keep asking for per-skill control in anthropics/claude-code (#14920, #22345, #27721, #39749, #43928, #80602, #82424, #98220, #101061).

### How Vercel's `skills` CLI installs skills

[`skills`](https://github.com/vercel-labs/skills) (`npx skills add <repo>`) works at the other end, and for many agents at once: Claude Code, Codex, Cursor, Gemini CLI and dozens more. It finds the skills in a repository (including the ones a Claude Code plugin manifest declares), lets you pick some with `--skill`, keeps one canonical copy of each in `.agents/skills/<name>/` and links it into each agent's folder, such as `.claude/skills/`. `skills-lock.json` records the source, commit and a content hash, so `check`, `update` (with `--discover` for skills added upstream) and `install` can follow and restore it.

That solves "I only want three skills from that repository", across agents. What it leaves open for a Claude Code user:

- **Skills come out of their plugin.** What gets installed is the skill's own folder. A skill that runs `${CLAUDE_PLUGIN_ROOT}/scripts/check.mjs` or reads `${CLAUDE_PLUGIN_ROOT}/docs/guide.md` no longer has those files next to it.
- **Everything lands in one flat namespace.** Skills from every source sit side by side with your own. When two sources publish the same name, installing the second overwrites the first; `--rename` fixes it one skill at a time, once you have noticed.
- **Installed or not, nothing in between.** Turning a skill off means removing it and adding it back later. There is no switch for a whole source that remembers which of its skills you had chosen.

### What skllz does about it

skllz keeps **every source whole**, and puts the parts you switch on into `~/.claude/skills`.

1. **Sources are cloned whole.** `skllz add <git-url|path>` clones the repository into `~/.skllz/sources/<name>/` (a local folder is read in place). Nothing is picked apart at this stage, so a later step can still see the files a skill depends on.
2. **One tree, two levels of switches.** `skllz list` shows every source and every skill in it. `skllz off <source>` drops a whole source but remembers your per-skill choices, so `skllz on <source>` brings them back. `skllz on <source>/<skill>` switches one skill.
3. **Following upstream is visible.** `skllz update` runs `git pull` and reports, per source, which skills **appeared**, **disappeared** or **changed**. A skill that appears upstream starts **off**: an update never silently changes what your sessions load. (Set `"newSkills": "on"` on a source you trust to follow it fully.)
4. **Skills are linked in place.** `skllz apply` puts a symbolic link for each skill that is on into `~/.claude/skills/`, pointing into its source, so it loads under its own name next to the skills you keep there yourself, and a `skllz update` or an edit in a local folder shows in the next session. A skill that reads files through `${CLAUDE_PLUGIN_ROOT}` needs a plugin around it: those are copied into `~/.claude/skills/<name>/` with a `.claude-plugin/plugin.json`, a folder Claude Code "auto-loads next session as `<name>@skills-dir`" (`claude plugin init --help`), and appear as `<name>:<skill>`. Set `"layout": "plugin"` to put every skill there.
5. **A name is changed only when it clashes.** When two skills that are on, or a skill and a folder already in `~/.claude/skills`, want the same name, `apply` writes each of them that you have not named yourself as `<source>-<skill>` (adding `-2`, `-3` if that is taken too) and says so. A name you give with `skllz rename` is kept as it is; two such names that clash stop `apply`.
6. **Dependencies travel with the skill.** A `skill-deps.json` next to a `SKILL.md` (or an entry in the configuration, for a source that does not ship one) names the plugin files, other skills, plugins and commands the skill needs. `apply` copies those files to the same path inside your plugin, so `${CLAUDE_PLUGIN_ROOT}/...` still resolves; pulls in a required skill you left off; and reports missing plugins and commands. A missing required file stops `apply` before anything is written. Every `${CLAUDE_PLUGIN_ROOT}` path a skill refers to that no manifest covers is listed. The format: [docs/spec/skill-deps.md](docs/spec/skill-deps.md).

One file, `~/.skllz/config.json`, holds every choice you make; besides it skllz keeps the clones in `~/.skllz/sources/` and the record of the links it made in `~/.skllz/links.json`, and writes the links and the plugin folder. Every command prints `--json` on request, so the full-screen view and a future desktop app drive the very same logic as the CLI.

## Commands

| command | what it does |
|---|---|
| `skllz add <git-url\|path> [--name n] [--skills-dir d] [--ref branch]` | Add a source. Git URLs (`https://`, `git@host:`, `ssh://`, `file://`) are cloned; anything else is a local folder read in place. Every skill starts on. |
| `skllz list` | The tree: `[x]` on, `[ ]` off, `[-]` partly on. |
| `skllz on\|off <source>[/<skill>] ...` | Switch sources or skills. Only the configuration changes until `apply`. |
| `skllz rename <source>/<skill> <new-name>` | Write that skill under another name (`"as"` in the configuration). Refused if a skill that is on is already written under that name; `--reset` instead of a new name gives the skill its own name back. |
| `skllz tui` | The tree on one screen, including skills pulled in by a dependency: arrow keys move, space switches, `s` saves the configuration, `a` saves and shows what `apply` would write (`y` writes it), `q` quits, Ctrl-C quits without saving. Marks every name clash `apply` would stop on. Reads every source when it opens. Needs a terminal. |
| `skllz update [<source>]` | `git pull` each git source and report `+` appeared, `-` disappeared, `~` changed. |
| `skllz apply [--dry-run] [--yes]` | Write the plugin. `--dry-run` shows what would be copied; `--yes` hides warnings. |
| `skllz status` | What is on, and whether the written plugin is up to date with the configuration. Warns when a skill shares its name with a skill folder in `~/.claude/skills`. |
| `skllz plugins` | What else loads: plugins installed through Claude Code (from `claude plugin list --json`, so it takes a few seconds), built-in plugins, and standalone skills in `~/.claude/skills`; warns for every name one of them shares with your plugin. |
| `skllz plugins off\|on <id>...` | Switch installed plugins off or on (`claude plugin disable` / `enable`, in each scope the plugin is installed in). skllz remembers what it switched off, per scope. `--dry-run` prints the commands. |
| `skllz plugins restore` | Switch back on what skllz switched off and is still off; drops from its record what you already switched on or uninstalled. |
| `skllz import plugin [<id>...] [--dry-run]` | Move installed plugins into skllz: for each one (every enabled plugin when no id is given), add the git repository (or local marketplace folder) its marketplace names as a source, with the skills folder of that plugin; a plugin whose marketplace entry lists its skills gets only those on. Then switch the installed plugin off, as `plugins off` does (`plugins restore` undoes it). Plugins from npm or other non-git sources, plugins without skills, and names already used by a source are listed and left as they are. |
| `skllz import skills [<lock file>] [--dry-run]` | Move what Vercel's `skills` installed into skllz: read its lock (default: the global one, `$XDG_STATE_HOME/skills/.skill-lock.json` or `~/.agents/.skill-lock.json`; a project's `skills-lock.json` can be named), add one source per repository and folder, and switch on only the skills in the lock, under the names they were installed as. skllz removes nothing; it prints the `npx skills remove` command for the copies, which would otherwise load twice. |
| `skllz deps check <skill-folder>...` | For skill authors: compare `skill-deps.json` with `SKILL.md`; exits 1 on a reference the manifest does not cover, a declared path or skill that does not exist, or a malformed manifest. Needs no configuration; meant for a skill repository's CI. |
| `skllz deps suggest <skill-folder> [--dry-run]` | Write a first `skill-deps.json` from the references in `SKILL.md`. Never replaces an existing one; `--dry-run` prints it. |

Every command accepts `--json`. Errors exit with status 1 and a message (`{"error": "..."}` with `--json`).

### Where skills are found in a source

skllz looks for `<name>/SKILL.md` under `skills/`, then `.claude/skills/`, then the top level; a repository that is itself one skill (`SKILL.md` at its root) works too. Pass `--skills-dir` for anything else. The layout found is stored in the configuration so later updates use the same one.

## Configuration

`~/.skllz/config.json` (move everything with `SKLLZ_HOME`):

```json
{
  "version": 1,
  "plugin": { "name": "my-skills", "outDir": "~/.claude/skills/my-skills", "layout": "links" },
  "sources": {
    "centaur": {
      "kind": "git",
      "location": "https://github.com/receptron/centaur",
      "skillsDir": "skills",
      "enabled": true,
      "newSkills": "off",
      "skills": {
        "ui-review": { "enabled": true },
        "chaff": { "enabled": true, "as": "chaff-js" }
      },
      "lastScan": { "ui-review": "<content hash>", "chaff": "<content hash>" },
      "dependencies": {
        "ui-review": { "version": 1, "files": [{ "path": "docs/ui-design.md" }] }
      }
    }
  }
}
```

Edit `plugin.name` and `plugin.outDir` by hand to choose the plugin's name and where it is written; the links go into the folder that holds `outDir`. `plugin.layout` is `links` (the default) or `plugin`, which copies every skill into the plugin. `dependencies` is optional: an entry there replaces the skill's own `skill-deps.json` entirely.

## Safety

- `apply` removes only the links it recorded in `~/.skllz/links.json`, and only while each still points where skllz made it point; a folder or link you put in `~/.claude/skills` is never replaced, and a skllz skill that wants its name is written as `<source>-<skill>` instead.
- For the plugin, `apply` writes only `plugin.outDir` and two hidden working folders next to it (`.<name>.skllz-staging`, `.<name>.skllz-previous`). It refuses to replace or delete any of these unless it carries the `.skllz-output.json` marker skllz writes into its own folders. A symbolic link at any of these paths, even one pointing at a skllz folder, is left alone and stops `apply`. Every removal and move goes through one check made immediately before it; skllz assumes no other program changes these folders while `apply` runs.
- The plugin is built in the staging folder and swapped in at the end, so a failed `apply` leaves the previous plugin in place; an `apply` killed half-way is repaired by the next one. `--dry-run` changes nothing, and only reports such leftovers.
- Commands that write take a lock in `~/.skllz/`, so two runs at once cannot overwrite each other's changes.
- If the output folder resolves into a git repository (a common setup: `~/.claude/skills` symlinked into a dotfiles repository), `apply` warns that its files will show up there as untracked.
- Git runs without a terminal prompt and with a timeout, so a private repository fails with a message instead of hanging.

## Limitations

- skllz builds a Claude Code plugin. If you share skills across several agents, `skills` is the better fit.
- Files a skill reaches through `${CLAUDE_PLUGIN_ROOT}` are copied only when a manifest declares them; the others are reported.
- `skllz deps check` and `deps suggest` read the skill's git repository as its source, so they refuse a folder outside git.
- A plugin a skill needs is reported but not checked: skllz cannot read the installed plugins yet.
- Symbolic links inside a source are not followed when looking for skills.
- `skllz import plugin` follows the plugin's repository, not the copy Claude Code installed: a source tracks its branch (or the `ref` the marketplace names), not the commit the marketplace pins.
- Whether `${CLAUDE_PLUGIN_ROOT}` resolves to the written plugin folder has not been verified yet. Loading itself has been: a new session lists the skills as `<name>:<skill>`.

## Roadmap

1. A full-screen tree view (`skllz` with no arguments): sources and skills as a tree with checkboxes, tri-state for sources, new and duplicate skills highlighted.
2. Local overlays: keep your own edits to an upstream skill across updates.
3. A desktop app on top of `--json`.

## Development

```sh
yarn install
yarn format && yarn lint && yarn build && yarn typecheck && yarn test
```

The decisions live in `src/core/` as pure functions with their own tests; `src/io/` touches the file system and git; `src/commands/` connects the two.

## License

MIT
