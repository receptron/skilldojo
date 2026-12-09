# #16: `skllz tui`, step 1 — the tree, switching, saving

Decided with the user: no new runtime dependency (built on `node:readline`), a command of its own (`skllz tui`; plain `skllz` still prints help), and this step covers the tree, switching and saving. `apply` stays a CLI step here; #20 adds it to the view.

## Screen

```
skllz  plugin my-skills  ·  3 skill(s) on
↑↓ move  →← open/close  space on/off  s save  q quit
▾ ◐ centaur  2/28 on
    ● ui-review
    ● issue-draft -> issue
    ○ chaff
▸ ○ anthropic  0/17 on
unsaved changes
```

- Sources sorted as in `skllz list`; a source opens to the skills of its last scan. `●` on, `○` off, `◐` partly on.
- A skill that is on and shares its written name with another skill that is on is marked `! same name as <source>/<skill>`, compared as `apply` compares folder names. In this step skills pulled in only as a dependency were not part of the check (they need the scanned sources); #18 replaced it with `apply`'s own plan, which includes them.
- The last line is a message: what just happened, or that there are unsaved changes.
- Lines are cut to the terminal's width; the list scrolls to keep the cursor visible; the screen redraws on resize.

## Keys

`↑`/`k`, `↓`/`j` move; `g`/Home, `G`/End jump; `→`/`l`/Enter open; `←`/`h` close (on a skill: go to its source); space switches; `s` saves; `q`/Esc quits, and with unsaved changes asks once (`q` again quits without saving); Ctrl-C quits at once without saving.

## Rules

- Switching calls the same `toggle` as `skllz on|off`. On a source, space flips the source's own switch, which keeps the per-skill choices.
- Saving: under the skllz lock, read the configuration again; if it is not what the view loaded (or last saved), refuse with a message and keep the edits on screen; else write it atomically.
- The view itself holds no lock, so other commands keep working while it is open.
- Refuses with `--json` and when stdin or stdout is not a terminal.

## Structure

- `src/core/tui.ts` (pure): state, key → state + effect (`save` / `exit`), rows, render to lines, scrolling.
- `src/core/written.ts` (pure): every scanned skill's written name and whether it is on; shared with `rename`.
- `src/io/terminal.ts`: raw mode, alternate screen, keypresses, resize, and putting the terminal back on every exit path.
- `src/commands/tui.ts`: the session loop (keys in, draw, save) with the terminal injected, so it is tested with scripted keys.

## Not in this step

`apply` from the view, skills pulled in by dependencies, rename, add, update, installed plugins.
