import type { Selected } from "./closure.ts";

export type DeclaredFile = { path: string; hash: string };
export type EntryFacts = { present: false } | { present: true; files: DeclaredFile[] };
export type Facts = {
  entries: ReadonlyMap<string, EntryFacts>;
  commands: ReadonlySet<string>;
  taken?: ReadonlySet<string>;
};

export type EntryRequest = { source: string; pluginRoot: string; path: string };

export const entryKey = (request: EntryRequest): string =>
  [request.source, request.pluginRoot, request.path].join("\0");

export const requestsOf = (selected: readonly Selected[]): EntryRequest[] =>
  selected.flatMap(({ scanned, manifest }) =>
    (manifest?.files ?? []).map((entry) => ({
      source: scanned.source,
      pluginRoot: scanned.pluginRoot,
      path: entry.path,
    })),
  );

export const commandsOf = (selected: readonly Selected[]): string[] => [
  ...new Set(selected.flatMap(({ manifest }) => (manifest?.commands ?? []).map((entry) => entry.name))),
];

export const NO_FACTS: Facts = { entries: new Map(), commands: new Set() };
