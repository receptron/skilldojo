# #26: link chosen skills straight into the skills folder

Decided with the user: skills are placed directly in `~/.claude/skills/<skill>` as symbolic links to their source; a skill that needs plugin files stays in the plugin; a name changes only on a clash.

## Layout

- `config.plugin.layout`: `"links"` (default) or `"plugin"` (everything in the plugin, the earlier behaviour).
- The skills folder is the plugin folder's parent (`~/.claude/skills` for the default `outDir`).
- A copy goes to the plugin when its SKILL.md names `${CLAUDE_PLUGIN_ROOT}` or its manifest declares files; otherwise it is linked. Each `Copy` carries `via: "link" | "plugin"`.
- Link target: the skill's folder in its source root (path source in place; git source in `~/.skllz/sources/<name>/`). On Windows a directory junction.

## Names

- After the closure, copies that share a written name (case-insensitively), or a linked copy whose name is a folder in the skills folder that skllz did not create, are renamed `<source>-<skill>`, unless the name came from `skllz rename`. A clash left after that still stops `apply`, as today.
- `plan.renamed` lists each automatic rename; `apply` prints them.

## Ownership

- `~/.skllz/links.json`: `{version: 1, links: [{name, target, source, skill}]}`.
- `apply` removes a recorded link only while it is still a link to its recorded target; creates links; refuses a path that exists and is not a recorded link. The record is saved with what is actually on disk, also after a failure.
- When no copy goes to the plugin, the plugin folder skllz wrote is removed.
- `status`, `plugins`: recorded links are not reported as standalone skills; `status` says whether the links match the plan.

## Not here

Copy-instead-of-link for git sources; relative-path references other than `${CLAUDE_PLUGIN_ROOT}`.
