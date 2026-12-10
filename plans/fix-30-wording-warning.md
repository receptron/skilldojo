# Wording after 0.2.0, and the optional-skill warning (#30)

## Wording

`apply` places links and a plugin, so messages stop saying "write the plugin":

- one shared note, `APPLY_NOTE` in `src/core/notes.ts`: `run "skllz apply" to place the skills`, used by `add`, `on` / `off`, `rename`, `import` and the TUI's save messages;
- TUI preview hint: `y applies  ·  any other key goes back`; the quit summary: `saved, and applied`;
- `skllz help`: the tagline, `apply` and `status` lines describe links plus the plugin.

Errors that are about the plugin folder itself (`cannot write the plugin to ...`) keep their wording.

## Warning

`resolveClosure` warned `X can use Y, which is off` for every optional skill reference whose skill is off. It now collects those references and, once every selected skill is known, drops the ones whose name is the written name (own name or `as`, compared with `outputKey`) of a skill that is on. A reference that nothing provides still warns. Required references are unchanged.

Test: `test/test_closure.ts` — the warning is dropped when another source's skill with that name is on, dropped when a skill renamed to that name is on, and kept otherwise.
