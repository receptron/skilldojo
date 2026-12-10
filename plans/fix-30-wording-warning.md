# Wording after 0.2.0, and the optional-skill warning (#30)

## Wording

`apply` places links and a plugin, so messages stop saying "write the plugin":

- one shared note, `APPLY_NOTE` in `src/core/notes.ts`: `run "skllz apply" to place the skills`, used by `add`, `on` / `off`, `rename`, `import` and the TUI's save messages;
- TUI preview hint: `y applies  ·  any other key goes back`; the quit summary: `saved, and applied`;
- `skllz help`: the tagline, `apply` and `status` lines describe links plus the plugin.

Errors that are about the plugin folder itself (`cannot write the plugin to ...`) keep their wording.

## Warning

`resolveClosure` warned `X can use Y, which is off` for every optional skill reference whose skill is off. It now returns those references as `off`, and `buildPlan` reports them through `offWarnings`, dropping the ones whose name is a final written name (after `rename` and automatic clash renames, compared with `outputKey`) of a skill that is on. A reference that nothing provides still warns. Required references are unchanged.

Tests: `test/test_closure.ts` pins `offWarnings` (provided, not provided, case); `test/test_plan.ts` drops the warning when another source's skill of that name is on, and keeps it when two such skills clash and are both renamed.
