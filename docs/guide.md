# Using skllz: a walkthrough with real plugins

This guide picks skills from four real sources and places them in `~/.claude/skills`, shows every command's actual output, and then compares skllz with installing plugins through Claude Code and with Vercel's `skills` CLI, so you can tell which one fits your case. For the reference (every command, the configuration, safety), see the [README](../README.md).

- [When skllz helps, and when it does not](#when-skllz-helps-and-when-it-does-not)
- [Walkthrough](#walkthrough)
- [Two skills with one name](#two-skills-with-one-name)
- [Following upstream](#following-upstream)
- [Skills that need files from their plugin](#skills-that-need-files-from-their-plugin)
- [Living next to installed plugins](#living-next-to-installed-plugins)
- [Moving over from installed plugins and from `skills`](#moving-over-from-installed-plugins-and-from-skills)
- [Comparison](#comparison)
- [Undoing everything](#undoing-everything)

## When skllz helps, and when it does not

skllz is worth it when at least one of these is true:

1. **You want a few skills out of a big collection.** [receptron/centaur](https://github.com/receptron/centaur) and [anthropics/skills](https://github.com/anthropics/skills) each ship a couple of dozen skills. Installing either as a plugin loads all of them, and each skill's description takes room in every session's context whether you use it or not.
2. **Your skills come from several publishers.** Anthropic's document skills, Vercel's React guidance, your team's review workflow: three sources, three update schedules, one session.
3. **You want upstream changes, but not surprises.** A new skill appearing in a repository you follow should be something you decide to load, not something that happens to you on the next update.
4. **Two sources use the same name.** It happens with real repositories (see [below](#two-skills-with-one-name)); you want to hear about it before the session loads both.
5. **You try selections.** Switch a whole source off for a day and back on, and get exactly your earlier picks back.

Use something else when:

- **You need a plugin's hooks, agents, MCP servers or commands.** skllz places skills only. Install that plugin through Claude Code.
- **You share skills across several agents** (Codex, Cursor, Gemini CLI...). Vercel's `skills` installs one copy for all of them; skllz places skills for Claude Code only.
- **The selection should live in a project repository for your team.** Commit the skills into `.claude/skills/` (by hand or with `skills`); skllz manages your personal setup under your home folder.

## Walkthrough

### 1. Add the sources

```console
$ npx skllz add https://github.com/anthropics/skills --name anthropic
added anthropic: 19 skill(s), all on (git https://github.com/anthropics/skills)
run "skllz apply" to place the skills

$ npx skllz add https://github.com/vercel-labs/agent-skills --name vercel
added vercel: 9 skill(s), all on (git https://github.com/vercel-labs/agent-skills)
run "skllz apply" to place the skills

$ npx skllz add https://github.com/receptron/centaur
added centaur: 33 skill(s), all on (git https://github.com/receptron/centaur)
run "skllz apply" to place the skills
```

Each repository is cloned whole into `~/.skllz/sources/<name>/`. skllz found the skills itself: all three keep them under `skills/<name>/SKILL.md`. (anthropics/skills also has `template/SKILL.md`; it is outside `skills/`, so it is not offered as a skill.)

A marketplace repository holds many plugins, each with its own `skills/` folder. Point `--skills-dir` at the one you want. Here, only the `frontend-design` plugin out of [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official):

```console
$ npx skllz add https://github.com/anthropics/claude-plugins-official \
    --name frontend-design --skills-dir plugins/frontend-design/skills
added frontend-design: 1 skill(s), all on (git https://github.com/anthropics/claude-plugins-official)
run "skllz apply" to place the skills
```

(This clones the whole marketplace for one plugin. Sharing one clone between several sources is on the list.)

### 2. Pick

Every skill starts on. The fastest way to a small selection is to switch whole sources off and then the skills you want on:

```console
$ npx skllz off anthropic vercel centaur
off: anthropic, vercel, centaur
run "skllz apply" to place the skills

$ npx skllz on anthropic/pdf anthropic/docx anthropic/xlsx \
    vercel/react-best-practices centaur/ui-review centaur/issue-draft
on: anthropic/pdf, anthropic/docx, anthropic/xlsx, vercel/react-best-practices, centaur/ui-review, centaur/issue-draft
run "skllz apply" to place the skills
```

Switching one skill on in a source that is off turns the source back on **with only that skill**; the rest stay off. `list` shows the result (skills that are off are left out here for space):

```console
$ npx skllz list
[-] anthropic  3/19 on  (git https://github.com/anthropics/skills)
  [x] docx
  [x] pdf
  [x] xlsx
[-] centaur  2/33 on  (git https://github.com/receptron/centaur)
  [x] issue-draft
  [x] ui-review
[x] frontend-design  1/1 on  (git https://github.com/anthropics/claude-plugins-official)
  [x] frontend-design
[-] vercel  1/9 on  (git https://github.com/vercel-labs/agent-skills)
  [x] react-best-practices
```

`[x]` on, `[ ]` off, `[-]` some on. Nothing on disk has changed yet: `on` and `off` only edit `~/.skllz/config.json`.

The same choices can be made on one screen with `npx skllz tui`: the tree of sources and skills, with `●` on, `○` off, `◐` partly on and `+` pulled in because a skill that is on needs it (`<- needed by ...`, as `list` shows it). Arrow keys (or `j`/`k`) move, right and left open and close a source, space switches the line under the cursor by the same rules as `on` / `off`, `s` saves, `a` saves and shows what `apply --dry-run` would write (with its warnings, or why it would stop) and `y` there writes it, and `q` quits (asking once if something is unsaved); Ctrl-C quits at once without saving. A skill that will be written under another name shows it (`-> name`), whether you gave it with `rename` or skllz gives it because of a clash; a clash `apply` would stop on is marked, pulled-in skills included. The view works these out the way `apply` does, from every source read once when it opens. Apart from `a` then `y`, it only edits `~/.skllz/config.json`, and it refuses to save or apply over changes another `skllz` made while it was open.

### 3. Look before writing

```console
$ npx skllz apply --dry-run
would link 6 skill(s) into ~/.claude/skills
  docx  <- anthropic/docx
  frontend-design  <- frontend-design/frontend-design
  issue-draft  <- centaur/issue-draft
  pdf  <- anthropic/pdf
  react-best-practices  <- vercel/react-best-practices
  xlsx  <- anthropic/xlsx
would write 1 skill(s) to ~/.claude/skills/my-skills
  ui-review  <- centaur/ui-review
warning: ui-review refers to plugin files that are not copied: ${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md
```

The warning is explained in [Skills that need files from their plugin](#skills-that-need-files-from-their-plugin).

### 4. Write

```console
$ npx skllz apply
linked 6 skill(s) into ~/.claude/skills
wrote 1 skill(s) to ~/.claude/skills/my-skills
Claude Code loads it in the next session as my-skills@skills-dir
warning: ui-review refers to plugin files that are not copied: ${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md
```

Each skill is a symbolic link straight into its source, next to the skills you put in `~/.claude/skills` yourself. Only `ui-review` went into a plugin, because its `SKILL.md` reads files through `${CLAUDE_PLUGIN_ROOT}`, which only a plugin has:

```
~/.claude/skills/
  docx -> ~/.skllz/sources/anthropic/skills/docx
  frontend-design -> ~/.skllz/sources/frontend-design/plugins/frontend-design/skills/frontend-design
  issue-draft -> ~/.skllz/sources/centaur/skills/issue-draft
  pdf -> ~/.skllz/sources/anthropic/skills/pdf
  react-best-practices -> ~/.skllz/sources/vercel/skills/react-best-practices
  xlsx -> ~/.skllz/sources/anthropic/skills/xlsx
  my-skills/
    .claude-plugin/plugin.json
    .skllz-output.json          # what was applied; marks the folder as skllz's
    skills/ui-review/
```

In the next session the linked skills appear under their own names (`/pdf`, `/issue-draft`), and `ui-review` as `my-skills:ui-review`. A skill whose `SKILL.md` says `disable-model-invocation: true` is only run when you type it, so Claude does not list it among the skills it may call.

A link shows the source as it is now. Editing a skill in a local folder source takes effect in the next session without `apply`, and so does `skllz update` pulling a git source. skllz records the links it made in `~/.skllz/links.json` and only ever removes those. To put every skill into the plugin instead, as copies that change only on `apply`, set `"layout": "plugin"` in the configuration.

### 5. Check

```console
$ npx skllz status
config: ~/.skllz/config.json
plugin: my-skills -> ~/.claude/skills/my-skills (up to date)
links: 6 skill(s) in ~/.claude/skills
skills on: 7
  anthropic: 3/19 on
  centaur: 2/33 on
  frontend-design: 1/1 on
  vercel: 1/9 on
warning: 1 skill(s) refer to plugin files that are not copied; "skllz apply --dry-run" lists them
```

`up to date` means the last `apply` wrote exactly what the configuration selects now: the links recorded in `~/.skllz/links.json` are the ones the selection asks for, and for the plugin skllz compares the record it keeps in `.skllz-output.json` with the current selection and the hashes of the selected skills in the sources. It does not re-read the copied files, so an edit made by hand inside the plugin folder does not show here (and is replaced by the next `apply`). After an `on`, an `off`, or an upstream change to a skill that is on, it says `behind the config: run "skllz apply"`.

## Two skills with one name

`frontend-design` exists in anthropics/skills and, as a plugin of its own, in anthropics/claude-plugins-official. A skill keeps its own name unless another one takes it; with both on, `apply` writes each skill you have not named yourself as `<source>-<skill>` (adding `-2`, `-3` if that is taken too) and says so:

```console
$ npx skllz on anthropic/frontend-design
$ npx skllz apply
linked 7 skill(s) into ~/.claude/skills
wrote 1 skill(s) to ~/.claude/skills/my-skills
Claude Code loads it in the next session as my-skills@skills-dir
warning: ui-review refers to plugin files that are not copied: ${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md
note: anthropic/frontend-design is written as anthropic-frontend-design: frontend-design is already taken
note: frontend-design/frontend-design is written as frontend-design-frontend-design: frontend-design is already taken
```

Neither has a name of your own here, so both are renamed, and the result does not depend on which source was added first. The same happens when a folder you put in `~/.claude/skills` yourself already has the name: your folder stays, and skllz's link takes `<source>-<skill>`.

To choose the names yourself:

- **Keep one.** `npx skllz off anthropic/frontend-design`, and the other gets its own name back on the next `apply`.
- **Name them.** `npx skllz rename anthropic/frontend-design frontend-design-anthropic`. This records `"as": "frontend-design-anthropic"` on that skill in `~/.skllz/config.json`. A name given this way is never changed by skllz; two skills given the same name stop `apply` until one is changed. A name that a skill that is on is already written under is refused; `--reset` in place of the new name gives the skill its own name back.

Installing both plugins through Claude Code would have loaded both, as `anthropic:frontend-design`-style names from two plugins; installing both with `skills` would have let the second overwrite the first.

## Following upstream

```console
$ npx skllz update
anthropic: no change
centaur: no change
frontend-design: no change
vercel: no change
```

`update` runs `git pull` in each clone and compares every skill's content with the last scan. When a source does change, the report looks like this:

```
centaur: 3 change(s)
  + new-skill (off: turn on with skllz on)
  - retired-skill
  ~ ui-review
```

- `+` a skill appeared upstream. It starts **off**: your sessions do not change until you decide.
- `-` a skill disappeared. If it was on, `apply` and `status` warn that it is gone.
- `~` a skill's files changed. A linked skill shows the new content from the next session; a skill in the plugin gets it on the next `apply`.

A source you trust to follow fully can take new skills as on: set `"newSkills": "on"` on it in the configuration.

`update` adds and removes no link and leaves the plugin as it is; run `apply` when you have read the report.

## Skills that need files from their plugin

Some skills are not only a `SKILL.md`. centaur's `ui-review` reads `${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md`, a file that lives in the plugin, outside the skill's folder. Lifted out alone, the skill would point at a file that is not there.

A skill can say what it needs in a `skill-deps.json` next to its `SKILL.md` ([format](spec/skill-deps.md)). When the source does not ship one, write the same thing into your configuration, under the source:

```json
"dependencies": {
  "ui-review": { "version": 1, "files": [{ "path": "docs/ui-design.md" }] }
}
```

`apply` then copies `docs/ui-design.md` to the same path inside your plugin, so `${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md` resolves again. A folder entry ends in `/` and brings everything under it. A skill named under `skills` is pulled in even if you left it off, and `list` marks it `[+]`. A required file that is missing stops `apply` before anything is written.

References that no manifest covers are still listed by `apply --dry-run` and `apply` (unless `--yes` hides warnings), and summarised by `status`.

If you write skills yourself, two commands keep the manifest honest. `skllz deps suggest skills/ui-review` writes a first `skill-deps.json` from the references in `SKILL.md`; move reading material to `mentions` and mark what is optional. `skllz deps check skills/*/` then fails (exit 1) whenever `SKILL.md` starts needing a file the manifest does not name, or the manifest names something that is gone. Put it in the repository's CI:

```sh
npx skllz deps check skills/*/
```

## Living next to installed plugins

The plugin skllz writes is meant to be loaded **in addition to** whatever you installed through Claude Code or with `skills`. If centaur is also installed as a plugin, the session has both `centaur:ui-review` and `my-skills:ui-review`.

`skllz plugins` shows what else loads, and which of your skills it shares a name with:

```console
$ skllz plugins
installed plugins:
  [x] centaur@centaur  user, 28 skill(s)
built-in plugins:
  [x] cc-plugin-easel@builtin
standalone skills in /home/you/.claude/skills: 12 (3 linked)
warning: ui-review is also loaded from plugin centaur@centaur; "claude plugin disable centaur@centaur" or "skllz off centaur/ui-review" leaves one
```

It asks Claude Code (`claude plugin list --json`), which takes a few seconds, so `status` does not: `status` only warns about names shared with the skill folders in `~/.claude/skills`. skllz never moves or removes anything there.

To keep one copy, switch the installed plugin off for a while:

```console
$ skllz plugins off centaur@centaur
switched off: centaur@centaur (user)
note: a running Claude Code session picks this up when it restarts
$ skllz plugins restore
switched on: centaur@centaur (user)
note: a running Claude Code session picks this up when it restarts
```

`off` and `on` run `claude plugin disable` / `enable` in each scope the plugin is installed in (`user`, `project` or `local`; a plugin also installed in any other scope is refused). skllz remembers what **it** switched off, per scope, in `~/.skllz/plugins-off.json`; a plugin that was already off is left alone and not remembered, so `restore` never switches on something you had switched off yourself. `restore` looks at the current state first: a plugin you already switched back on, or that is no longer installed in that scope, is dropped from the record and named. An id that is not installed, or does not look like `<name>@<marketplace>`, stops the whole command before anything runs, and so does a record skllz cannot write; if saving fails after a switch anyway, skllz stops and prints the `claude` command that undoes it. `--dry-run` prints the `claude` commands instead.

## Moving over from installed plugins and from `skills`

If you already installed plugins through Claude Code, or skills with Vercel's `skills`, `skllz import` turns them into sources so you do not have to look up each repository by hand. Run it with `--dry-run` first: it prints what it would add and changes nothing.

### Plugins installed through Claude Code

`skllz import plugin` asks Claude Code which plugins are installed (`claude plugin list --json`), looks each one up in its marketplace (`~/.claude/plugins/known_marketplaces.json` and the marketplace's `.claude-plugin/marketplace.json`), and adds the git repository the marketplace names (or the marketplace's folder, for a marketplace added from a local folder), with that plugin's skills folder. With no id it takes every enabled plugin; name ids to take only those.

Anthropic's `document-skills` plugin, from the `anthropics/skills` marketplace, lists four skills of the repository's nineteen. Imported, it becomes a source with those four on:

```console
$ skllz import plugin document-skills@anthropic-agent-skills --dry-run
would add document-skills <- https://github.com/anthropics/skills.git (skills in skills; on: xlsx, docx, pptx, pdf)
would switch off document-skills@anthropic-agent-skills
$ skllz import plugin document-skills@anthropic-agent-skills
added document-skills <- https://github.com/anthropics/skills.git (skills in skills; on: xlsx, docx, pptx, pdf)
switched off: document-skills@anthropic-agent-skills (user)
note: run "skllz apply" to place the skills
note: a running Claude Code session picks this up when it restarts
$ skllz list
[-] document-skills  4/19 on  (git https://github.com/anthropics/skills.git)
...
```

The installed plugin is switched off the way `skllz plugins off` does it, and recorded, so `skllz plugins restore` switches it back on. From here it is an ordinary source: switch more of its skills on or off, then `skllz apply`.

What is not imported is listed with the reason, and left installed and on:

- a plugin from npm or another source that is not a git repository;
- a plugin whose installed copy has no skills (one that only adds a language server, hooks or MCP servers);
- a plugin whose name is already a source in your configuration.

The source follows the repository's branch (or the `ref` the marketplace names). It does not stay on the commit the marketplace pinned; `skllz update` shows you what changed before you apply it.

### Skills installed with `skills`

`skllz import skills` reads the lock file `skills` writes. By default that is the global lock, for skills installed with `-g`: `$XDG_STATE_HOME/skills/.skill-lock.json`, or `~/.agents/.skill-lock.json` when `XDG_STATE_HOME` is not set. Name a project's `skills-lock.json` to import from a project instead.

Skills from the same repository and folder become one source, with only the skills in the lock on. A skill installed under another name (`skills add --rename`) keeps that name through `as`. After `npx skills add anthropics/skills -g --skill pdf --skill xlsx`:

```console
$ skllz import skills
added skills <- https://github.com/anthropics/skills.git (skills in skills; on: pdf, xlsx)
note: run "skllz apply" to place the skills
note: the copies "npx skills" installed still load; remove them with: npx skills remove -g pdf xlsx
```

skllz does not remove what `skills` installed. While Vercel's `~/.claude/skills/pdf` is there, `apply` links skllz's copy as `skills-pdf` (the name is taken), so the session has both. The printed command removes only Vercel's folders and their lock entries; the next `apply` then gives the link its own name, `pdf`.

Skills from npm packages or from a website (`sourceType` other than `github`, `gitlab`, `git` or `local`), entries without a path, and a repository folder that is already a source are listed and skipped; for the last, skllz prints the `skllz on` command that switches the same skills on in the existing source.

## Comparison

| | Claude Code plugins | Vercel `skills` | skllz |
|---|---|---|---|
| What you choose | a whole plugin | individual skills | individual skills, or a whole source |
| Many sources at once | yes, one plugin each | yes | yes |
| Turn a skill off and back on | no (whole plugin only) | remove, then add again | `off` / `on`, choices remembered |
| Switch a whole source off, keep the picks | disable the plugin | no | `off <source>` / `on <source>` |
| Namespace | `<plugin>:<skill>` per plugin | flat, next to your own skills | flat, next to your own skills; `<your-plugin>:<skill>` for skills that need plugin files |
| Same name from two sources | both load, under two plugin names | the second install overwrites the first; `--rename` | both written as `<source>-<skill>`, and reported; `skllz rename` |
| New skill upstream | loads on the next plugin update | `update --discover` installs it | reported, starts off |
| Files outside the skill folder | travel with the plugin | not installed | copied when a manifest declares them; the rest reported |
| Hooks, agents, MCP, commands | yes | no | no |
| Agents supported | Claude Code | Claude Code, Codex, Cursor, Gemini CLI and many more | Claude Code |
| Where it writes | `~/.claude/plugins/` | `.agents/skills/` plus links in each agent's folder | links in `~/.claude/skills/`, plus `~/.claude/skills/<your-plugin>/` |

The short version: plugins keep a skill and its files together but give you no choice inside them; `skills` gives you the choice and works across agents, but takes skills out of their plugin; skllz keeps each source whole, gives you the choice with memory, links what can stand alone and puts what needs its plugin files into a plugin of your own.

## Undoing everything

skllz has no uninstall command yet. It touched three places, all shown by `skllz status`:

- **the links**, on the `links:` line, listed in `~/.skllz/links.json`. Switch everything off and run `skllz apply` first: that removes every link it recorded, and the plugin folder too.
- **the plugin folder**, on the `plugin:` line (`~/.claude/skills/my-skills` unless you changed `plugin.outDir`). If an `apply` was interrupted, there may also be `.my-skills.skllz-staging` or `.my-skills.skllz-previous` next to it. skllz owns each of these only if it is a real folder (not a symbolic link) holding `.skllz-output.json` as a regular file, the marker skllz writes into its own folders; remove only those, and look at anything else before touching it.
- **`~/.skllz`** (or `SKLLZ_HOME` if you set it), on the `config:` line: the configuration, the clones, the record of the links it made, and the record of plugins skllz switched off. Run `skllz plugins restore` before removing it. A source added from a local folder was read in place and is not inside it.

With the default paths, this removes each of the three folders only when it carries the marker, and names any it leaves alone:

```sh
for dir in ~/.claude/skills/my-skills ~/.claude/skills/.my-skills.skllz-staging ~/.claude/skills/.my-skills.skllz-previous; do
  if [ -d "$dir" ] && [ ! -L "$dir" ] && [ -f "$dir/.skllz-output.json" ] && [ ! -L "$dir/.skllz-output.json" ]; then
    rm -rf "$dir"
  elif [ -e "$dir" ] || [ -L "$dir" ]; then
    echo "left alone, not skllz's: $dir"
  fi
done
rm -rf ~/.skllz
```

Nothing else on your machine was touched.
