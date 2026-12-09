# #20: `apply` from `skllz tui`

Chosen by the user as the second TUI step (after #18, on which this is built).

## Behaviour

- `a` saves unsaved changes first (same on-disk check as `s`; if the save is refused, nothing else happens), then runs `skllz apply --dry-run` and shows its output on its own screen: the summary, then warnings and notes, then what is written.
- On that screen `y` runs `skllz apply`; any other key goes back with "nothing written". Ctrl-C still quits.
- If `apply --dry-run` stops (name clash, foreign folder, missing required dependency…), the reasons are shown and `y` does nothing.
- `y` writes only what the preview showed: under one lock, the configuration on disk is compared with what the view saved and the plan is worked out again and compared with the one shown; if either changed (another `skllz`, or a source changed), nothing is written and that is shown.
- Keys pressed while saving, previewing or applying are dropped, so a `y` typed before the preview appears does not confirm it.
- The result (what `apply` printed, or why nothing was written) is shown; any key goes back to the tree.
- A panel longer than the screen is cut, with a last line saying how many lines are left and that `skllz apply --dry-run` lists them all.

## Structure

- `src/core/tui-panel.ts` (pure): the outcome of a run → preview / result panel, hint, fitting to the height.
- `src/core/tui.ts`: `panel` in the state; keys `a` / `y`; a panel takes every key; effects `preview` / `apply`.
- `src/commands/apply.ts`: `apply` split into prepare (plan, blockers, recovery, foreign-folder check, warnings), preview output and write, so the view can run them under its own lock.
- `src/commands/tui.ts`: preview and write through those pieces, turning output or errors into an outcome.

## Not here

Renaming from the view.
