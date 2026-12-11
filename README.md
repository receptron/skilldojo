# skllz

**Use the skills you want from Claude Code plugins and skill repositories, one at a time, next to your own.**

## The problem

You probably have skills from more than one place:

- **Your own**, in `~/.claude/skills/`.
- **A plugin**, perhaps one you made from your best skills so others can use them. Install it, and Claude Code loads both copies: `refactor-safely` from your folder and `my-plugin:refactor-safely` from the plugin, side by side, for every skill they share.
- **Someone else's repository or plugin**, of which you want a part. `pptx` lives in the `document-skills` plugin together with `xlsx`, `docx` and `pdf`. Install the plugin for `pptx` and all four are loaded, and each skill's description takes room in every session's context whether you use it or not.

What you want is simple to say: **this skill from here, that one from there, and nothing else**, and to change your mind later without starting over. Neither of the two ways to install skills today does that.

### Plugins are all or nothing

Claude Code reads skills from three places:

| where | example | listed as |
|---|---|---|
| your own folder | `~/.claude/skills/<skill>/SKILL.md` | `<skill>` |
| the project | `.claude/skills/<skill>/SKILL.md` | `<skill>` |
| a plugin | installed with `/plugin install` or `claude plugin install` | `<plugin>:<skill>` |

A plugin's strength is that a skill and the files it needs travel together: a skill reads its scripts and reference docs through `${CLAUDE_PLUGIN_ROOT}`, the plugin's own folder. Its weakness is that it is a unit:

- `claude plugin enable` and `disable` work on the whole plugin. There is no switch for one skill inside it.
- The `skillOverrides` setting, which switches your own skills, does not reach plugin skills. A permission rule `Skill(name)` stops a skill from being called, but it is still listed and its description still costs context.
- A skill in your folder and a skill of the same name in a plugin are both loaded.

People have asked for per-skill control in anthropics/claude-code. Open as of 2026-12-10: [#14920](https://github.com/anthropics/claude-code/issues/14920) (disable individual plugin skills), [#98220](https://github.com/anthropics/claude-code/issues/98220) (`skillOverrides` for plugin skills), [#22345](https://github.com/anthropics/claude-code/issues/22345) (`disable-model-invocation` for plugin skills), [#101061](https://github.com/anthropics/claude-code/issues/101061) (the desktop app). Closed: [#43928](https://github.com/anthropics/claude-code/issues/43928), [#82424](https://github.com/anthropics/claude-code/issues/82424), [#39749](https://github.com/anthropics/claude-code/issues/39749), [#80602](https://github.com/anthropics/claude-code/issues/80602). skllz is for the meantime.

### Vercel's `skills` takes skills out of their plugin

[`skills`](https://github.com/vercel-labs/skills) (`npx skills add <repo>`) installs individual skills, for Claude Code, Codex, Cursor, Gemini CLI and many more agents at once. If you share skills across agents, it is the better fit. For a Claude Code plugin, two things go missing:

- **Only the skill's own folder is installed.** A skill that runs `${CLAUDE_PLUGIN_ROOT}/scripts/check.mjs` or reads `${CLAUDE_PLUGIN_ROOT}/docs/guide.md` keeps its instructions but loses the files they point to.
- **Name clashes are silent.** Skills from every source share one folder with your own; when two sources publish the same name, the second install overwrites the first.

And a skill is installed or not: turning one off means removing it and adding it back later.

## What skllz does

skllz keeps each source **whole**, lets you switch its skills **on and off one at a time**, and places the ones that are on **in `~/.claude/skills/`**, next to your own.

```sh
npx skllz add https://github.com/receptron/centaur   # clone a source; every skill starts on
npx skllz off centaur                                # the whole source off...
npx skllz on centaur/ui-review centaur/issue-draft   # ...then only the two you want
npx skllz apply                                      # place them in ~/.claude/skills/
```

The next Claude Code session loads exactly those two skills. Requires Node 24 or later and git. `npx skllz tui` does the picking on one screen.

| | Claude Code plugins | Vercel `skills` | skllz |
|---|---|---|---|
| What you choose | a whole plugin | individual skills | individual skills, or a whole source |
| Turn a skill off and back on | no | remove, then add again | `off` / `on`; choices are remembered |
| Same name twice | both load | the second overwrites the first | renamed to `<source>-<skill>`, and reported |
| Files outside the skill folder | travel with the plugin | not installed | the skill stays in a plugin of your own, with the files it declares |
| New skill upstream | loads on the next plugin update | `update --discover` installs it | reported by `update`; starts off |
| Agents | Claude Code | Claude Code, Codex, Cursor and many more | Claude Code |

How it works:

1. **Sources are kept whole.** `skllz add <git-url|path>` clones a repository into `~/.skllz/sources/<name>/`, or reads a local folder in place. Nothing is picked apart, so the files a skill depends on are still there.
2. **Two levels of switches.** `skllz on|off <source>/<skill>` switches one skill. `skllz off <source>` switches a whole source off and remembers which of its skills you had on, so `skllz on <source>` brings them back.
3. **Skills are linked, under their own names.** `skllz apply` puts a symbolic link for each skill that is on into `~/.claude/skills/`, pointing into its source. It loads as `/<skill>`, like the skills you keep there yourself, and a source that changes (`skllz update`, or an edit in a local folder) shows in the next session.
4. **Skills that need their plugin stay in one.** A skill that reads files through `${CLAUDE_PLUGIN_ROOT}`, or declares files in a `skill-deps.json`, is copied into a plugin of your own, `~/.claude/skills/<name>/`, together with those files at the same paths. Claude Code loads that folder as `<name>@skills-dir` with no install step (`claude plugin init --help`), and its skills appear as `<name>:<skill>`. In their `SKILL.md`, `${CLAUDE_PLUGIN_ROOT}` then points at this folder, so the copied files are found where the skill expects them. `apply` rebuilds this folder each time, but keeps a `node_modules` a skill had you install in it as long as that folder's `package.json` and lockfile are unchanged; when they change, it says to install again. References no manifest declares are listed before anything is written; the format is in [docs/spec/skill-deps.md](docs/spec/skill-deps.md). Set `"layout": "plugin"` to put every skill there instead.
5. **A name changes only when it clashes.** When two skills that are on, or a skill and a folder you already have in `~/.claude/skills/`, want the same name, `apply` writes each skill you have not named yourself as `<source>-<skill>` (then `-2`, `-3` if that is taken too) and says so. A name you give with `skllz rename` is kept; two such names that clash stop `apply`. Your own folders are never touched.
6. **Following upstream is visible.** `skllz update` pulls every git source and reports which skills **appeared**, **disappeared** or **changed**. A skill that appears upstream starts **off**, so an update never quietly adds to what your sessions load. (Set `"newSkills": "on"` on a source you trust.)
7. **Moving over is one command.** `skllz import plugin` turns installed plugins into sources and switches the installed copies off; `skllz import skills` adds sources for what Vercel's `skills` installed and prints the command that removes its copies.

One file, `~/.skllz/config.json`, holds every choice. Besides it skllz keeps the clones in `~/.skllz/sources/` and the list of links it made in `~/.skllz/links.json`. Every command prints `--json` on request.

For a walkthrough with real repositories, read the [guide](docs/guide.md).

> Status: early. Tested on Linux, macOS and Windows.

## Commands

| command | what it does |
|---|---|
| `skllz add <git-url\|path> [--name n] [--skills-dir d] [--ref branch]` | Add a source. Git URLs (`https://`, `git@host:`, `ssh://`, `file://`) are cloned; anything else is a local folder read in place. Every skill starts on. |
| `skllz list` | The tree: `[x]` on, `[ ]` off, `[-]` partly on. |
| `skllz on\|off <source>[/<skill>] ...` | Switch sources or skills. Only the configuration changes until `apply`. |
| `skllz rename <source>/<skill> <new-name>` | Write that skill under another name (`"as"` in the configuration). Refused if a skill that is on is already written under that name; `--reset` instead of a new name gives the skill its own name back. |
| `skllz tui` | The tree on one screen, including skills pulled in by a dependency: arrow keys move, space switches, `s` saves the configuration, `a` saves and shows what `apply` would write (`y` writes it), `q` quits, Ctrl-C quits without saving. Marks every name clash `apply` would stop on. Reads every source when it opens. Needs a terminal. |
| `skllz update [<source>]` | `git pull` each git source and report `+` appeared, `-` disappeared, `~` changed. |
| `skllz apply [--dry-run] [--yes]` | Place the skills that are on: links in `~/.claude/skills/`, and the plugin for skills that need one. `--dry-run` shows what would be linked and copied; `--yes` hides warnings. |
| `skllz status` | What is on, and whether the links and the plugin are up to date with the configuration. Warns when a skill shares its name with a skill folder in `~/.claude/skills`. |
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

- skllz places skills for Claude Code only. If you share skills across several agents, `skills` is the better fit.
- A linked skill shows its source as it is now: a `skllz update` or an edit in a local folder reaches the next session without `apply`. Only skills in the plugin are copies that change on `apply`.
- Files a skill reaches through `${CLAUDE_PLUGIN_ROOT}` are copied only when a manifest declares them; the others are reported.
- `skllz deps check` and `deps suggest` read the skill's git repository as its source, so they refuse a folder outside git.
- A plugin a skill needs is reported but not checked: skllz cannot read the installed plugins yet.
- Symbolic links inside a source are not followed when looking for skills.
- `skllz import plugin` follows the plugin's repository, not the copy Claude Code installed: a source tracks its branch (or the `ref` the marketplace names), not the commit the marketplace pins.

## Roadmap

1. Local overlays: keep your own edits to an upstream skill across updates.
2. A desktop app on top of `--json`.

## Development

```sh
yarn install
yarn format && yarn lint && yarn build && yarn typecheck && yarn test
```

The decisions live in `src/core/` as pure functions with their own tests; `src/io/` touches the file system and git; `src/commands/` connects the two.

## License

MIT
