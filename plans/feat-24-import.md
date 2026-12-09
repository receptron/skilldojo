# #24: `skllz import plugin` and `skllz import skills`

Decided with the user: two commands under `import`; an imported installed plugin is switched off afterwards (recorded, so `plugins restore` undoes it); what Vercel's CLI installed is never removed, only the removal command is printed.

## `skllz import plugin [<name@marketplace>...]`

- Ids default to every installed, enabled plugin that is not built in (`claude plugin list --json`).
- Where a plugin comes from: `<claude dir>/plugins/known_marketplaces.json` gives the marketplace (`github` repo, `git` url, or a local `directory`) and where it is checked out; its `.claude-plugin/marketplace.json` gives the plugin's `source`:
  - a relative path (`./plugins/x`): the marketplace's repository, skills under `plugins/x/skills`;
  - `{source: "github", repo, ref?}`, `{source: "url", url, ref?}`: that repository, skills under `skills`;
  - `{source: "git-subdir", url, path, ref?}`: that repository, skills under `<path>/skills`;
  - anything else (npm, command, …): reported as not importable.
- A marketplace entry that lists `skills` (paths relative to the plugin root, as anthropics/skills does) turns on only those skills; they must share one parent folder, which becomes the skills folder.
- The source is named after the plugin. A name already in the configuration is reported and skipped.
- Each source is cloned and scanned as `skllz add` does; then the plugins that were added are switched off with the `plugins off` machinery.

## `skllz import skills [<lock file>]`

- Default lock: `$XDG_STATE_HOME/skills/.skill-lock.json`, else `~/.agents/.skill-lock.json` (global installs). A file named `skills-lock.json` is a project lock.
- Entries with `sourceType` `github` (url from `sourceUrl`, else `https://github.com/<source>.git`), `gitlab`/`git` (`sourceUrl`), or `local` (a folder) are importable; others are reported.
- `skillPath` (a `SKILL.md` path or a folder) gives the skill's folder; entries are grouped by repository, ref and parent folder, one source per group, named like `skllz add` names it.
- Only the locked skills are on; a skill installed under another name (`--rename`) keeps that name through `as`.
- Prints `npx skills remove [-g] <names>` to remove the Vercel copies, which would otherwise load twice.

## Structure

- `src/core/import-plugin.ts`, `src/core/import-skills.ts` (pure): parsed JSON → importable origins, or the reason not.
- `src/core/imported.ts` (pure): an origin and a scan → the source's skill settings.
- `src/io/import-files.ts`: reading the marketplace records and the lock.
- `src/commands/import.ts`: both commands, reusing the clone/scan of `add` and the switch of `plugins off`.

## Not here

Importing project-scope plugin settings, npm-hosted skills, or pinning to the `sha` a marketplace records (sources follow their ref).
