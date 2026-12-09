# #20: `apply` from `skllz tui`

Chosen by the user as the second TUI step (after #18, on which this is built).

## Behaviour

- `a` saves unsaved changes first (same on-disk check as `s`; if the save is refused, nothing else happens), then runs `skllz apply --dry-run` and shows its output on its own screen: the summary, then warnings and notes, then what is written.
- On that screen `y` runs `skllz apply`; any other key goes back with "nothing written". Ctrl-C still quits.
- If `apply --dry-run` stops (name clash, foreign folder, missing required dependency…), the reasons are shown and `y` does nothing.
- Before writing, the configuration on disk is compared with what the view saved; if another `skllz` changed it in between, nothing is written and that is shown.
- The result (what `apply` printed, or why nothing was written) is shown; any key goes back to the tree.
- A panel longer than the screen is cut, with a last line saying how many lines are left and that `skllz apply --dry-run` lists them all.

## Structure

- `src/core/tui-panel.ts` (pure): the outcome of a run → preview / result panel, hint, fitting to the height.
- `src/core/tui.ts`: `panel` in the state; keys `a` / `y`; a panel takes every key; effects `preview` / `apply`.
- `src/commands/tui.ts`: runs the real `apply` command (dry run, then for real), turning its output or error into an outcome.

## Not here

Renaming from the view.
