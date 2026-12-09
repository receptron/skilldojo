# #18: `skllz tui` shows skills pulled in by dependencies

Chosen by the user as the next TUI step, together with `apply` from the view (a separate PR).

## Behaviour

- On opening, the view reads every source (not only the ones switched on), once. A source that cannot be read is named on the message line and contributes nothing.
- On every change it builds the same plan `apply` builds (`buildPlan`), from the sources that are switched on in the current configuration, and takes from it:
  - which skills are pulled in, and by whom: shown as `+ name  <- needed by a/x` when off, as `skllz list` shows `[+]`;
  - name clashes (`plan.collisions`): every skill in a clash is marked `! same name as ...`, pulled-in skills included. This replaces the check that only looked at skills switched on.
- The header adds how many skills are pulled in.

## Structure

- `src/io/scan.ts`: `scanAllSources` reads every source, reporting the ones it cannot read instead of throwing; `scanEnabledSources` is unchanged in behaviour.
- `src/core/tui-view.ts` (pure): plan → pulled-in map and clash map.
- `TuiState` carries the scanned skills; everything else stays pure.
