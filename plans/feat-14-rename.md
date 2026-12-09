# #14: `skllz rename`

Decided with the user: a command of its own with `--reset`, and a name already written by a skill that is on is refused.

## Command

- `skllz rename <source>/<skill> <new-name>` sets `as: <new-name>` on that skill in `~/.skllz/config.json`. Whether the skill is on does not change.
- `skllz rename <source>/<skill> --reset` removes `as`. A new name equal to the skill's own name does the same, so the config never holds `as` equal to the name.
- `--reset` together with a new name, a missing new name, or a target without `/<skill>` is a usage error.

## Rules (pure, `src/core/rename.ts`)

- The source must exist and the skill must be known to it, as for `on` / `off`.
- The new name must match the skill-name rule.
- A skill's written name is `as` if set, else its own name; only skills in the source's last scan are written.
- If another skill that is **on** is written under the new name, refuse and name it. If only skills that are off are, rename and warn with their names: switching one on later makes `apply` stop.
- Names are compared as `apply` compares folder names (`outputKey`: Unicode NFC, case ignored), so a name differing only in case is a clash.

## Not in scope

- Skills written only because another skill depends on them: `apply` still stops on those.
- Renaming sources or the plugin.

## Docs

`apply`'s collision message, README and `docs/guide.md` point to `skllz rename`.
