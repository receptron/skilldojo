# #6 part 2: switch installed plugins off for a while

Decided with the user: the commands live under `skllz plugins`, and `restore` looks at the current state first.

## Commands

- `skllz plugins off <id>...` — `claude plugin list` has one entry per installation, so one id can be installed in several scopes. For each installation that is on, `claude plugin disable --scope <scope> <id>`, and record `{id, scope}`. Any installation in a scope other than user / project / local refuses the id. An id that is already off is left alone and **not** recorded: skllz did not switch it off, so `restore` must not switch it on.
- `skllz plugins on <id>...` — `claude plugin enable --scope <scope> <id>` for each installation that is off, and drop it from the record.
- `skllz plugins restore` — reads the current state, then for each recorded `{id, scope}` (matched on both): still installed and off → enable; already on → drop from the record, and say so; no longer installed → drop, and say so.
- `--dry-run` prints what would run and changes nothing. Claude Code applies the change from the next session.

## Record

`~/.skllz/plugins-off.json`: `{ "version": 1, "plugins": [{ "id", "scope" }] }`, strict. Written atomically after **each** successful switch, under the skllz lock, so an interrupted run never forgets a plugin it switched off.

## Safety

- On Windows `claude` runs through the shell (it is a `.cmd`), so every id is checked against `<name>@<marketplace>` (letters, digits, `.`, `_`, `-`) and every scope must be `user`, `project` or `local` before anything runs.
- One failing switch does not stop the others; the run exits 1 and names it.
- An id that is not installed or malformed stops the whole command before anything runs; nothing is guessed.

## Modules

- `core/switched.ts` (pure): record schema, id and scope rules, and the steps for off / on / restore from the requested ids, the installed list and the record.
- `io/claude.ts`: one runner for `claude plugin list | disable | enable`.
- `commands/plugins.ts`: dispatch, run steps one by one, save the record after each.

## Tests

- Pure: every branch of off / on / restore, including malformed ids and scopes, duplicates, already-off, not installed, record entries that vanished.
- CLI: a fake `claude` that keeps on/off state in a file and logs its arguments; off → record → restore round trip; dry run runs nothing; a failing disable is reported and not recorded; Windows runs the same test with a `.cmd`.
- Never against the real `claude`.
