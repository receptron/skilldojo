# fix: keep installed dependencies across apply (#34)

## Problem

`apply` builds the plugin in a staging folder and swaps it in, then removes the previous folder.
Dependencies a skill told the user to install inside the plugin (`tools/skill-gepa/node_modules`)
go with it, on every apply — even one with nothing changed.

## Change

- `src/core/installs.ts` (pure): given the installs found in the previous folder and what the new
  folder holds at the same paths, decide which to keep:
  - keep when the folder is still there and its `package.json` and lockfiles are byte-identical;
  - drop, and say to install again, when they changed;
  - drop silently when the folder left the plugin, or the new folder already has a `node_modules`.
- `src/io/installs.ts`: find `node_modules` folders in the previous plugin (not inside another
  `node_modules` or `.git`), fingerprint `package.json` + lockfiles, move kept ones across.
- `src/io/output.ts`: after the swap and before the previous folder is removed, carry the installs.
  A failure to carry is reported, never fails the apply: the plugin itself was written.
- `apply` prints the result lines.

## Decisions

- Move, not copy: same parent directory, so a rename; no doubled disk use.
- Fingerprint = `package.json` and lockfiles (`yarn.lock`, `package-lock.json`, `pnpm-lock.yaml`,
  `bun.lock`), not the whole folder: source changes do not invalidate an install, a dependency
  change does.
- Only `node_modules`: the install output this was reported for. Other generated folders are not
  carried.
