import { z } from "zod";
import type { Selected } from "./closure.ts";
import { outputKey } from "./manifest.ts";
import { NAME_PATTERN, NAME_RULE } from "./names.ts";
import { references } from "./references.ts";

export const layoutSchema = z.enum(["links", "plugin"]);
export type Layout = z.infer<typeof layoutSchema>;
export type Via = "link" | "plugin";

export const needsPlugin = (item: Selected): boolean =>
  (item.manifest?.files.length ?? 0) > 0 || references(item.scanned.text).length > 0;

export const viaOf = (layout: Layout, item: Selected): Via =>
  layout === "plugin" || needsPlugin(item) ? "plugin" : "link";

type Named = { source: string; skill: string; to: string; via: Via; explicit: boolean };
export type Renamed = { key: string; from: string; to: string };

const fallbackName = (named: Named): string => `${named.source}-${named.skill}`;

const clashing = (all: readonly Named[], taken: ReadonlySet<string>) => {
  const counts = Map.groupBy(all, (named) => outputKey(named.to));
  return (named: Named): boolean =>
    (counts.get(outputKey(named.to))?.length ?? 0) > 1 || (named.via === "link" && taken.has(outputKey(named.to)));
};

const keyOf = (named: Named): string => `${named.source}/${named.skill}`;

const firstFree = (stem: string, limit: number, isFree: (name: string) => boolean): string =>
  [stem, ...Array.from({ length: limit }, (_, index) => `${stem}-${index + 2}`)].find(isFree) ?? stem;

const fallbacks = <T extends Named>(all: readonly T[], moving: readonly T[], taken: ReadonlySet<string>) => {
  const used = new Set(all.filter((item) => !moving.includes(item)).map((item) => outputKey(item.to)));
  const limit = all.length + taken.size;
  const chosen = new Map<T, string>();
  [...moving]
    .sort((a, b) => keyOf(a).localeCompare(keyOf(b)))
    .forEach((item) => {
      const isFree = (name: string) =>
        !used.has(outputKey(name)) && !(item.via === "link" && taken.has(outputKey(name)));
      const name = firstFree(fallbackName(item), limit, isFree);
      used.add(outputKey(name));
      chosen.set(item, name);
    });
  return chosen;
};

export const renameClashes = <T extends Named>(
  all: readonly T[],
  taken: ReadonlySet<string>,
): { named: T[]; renamed: Renamed[] } => {
  const clashes = clashing(all, taken);
  const chosen = fallbacks(
    all,
    all.filter((item) => !item.explicit && clashes(item)),
    taken,
  );
  const pairs = all.map((item) => ({ item, to: chosen.get(item) ?? item.to }));
  return {
    named: pairs.map(({ item, to }) => ({ ...item, to })),
    renamed: pairs
      .filter(({ item, to }) => to !== item.to)
      .map(({ item, to }) => ({ key: keyOf(item), from: item.to, to })),
  };
};

export const linkSchema = z.object({
  name: z.string().regex(NAME_PATTERN, NAME_RULE),
  target: z.string().min(1),
  source: z.string(),
  skill: z.string(),
});
const distinctNames = (links: readonly { name: string }[]): boolean =>
  new Set(links.map((link) => outputKey(link.name))).size === links.length;

export const linkRecordSchema = z.object({
  version: z.literal(1),
  links: z.array(linkSchema).refine(distinctNames, "two links share a name"),
});
export type Link = z.infer<typeof linkSchema>;
export type LinkRecord = z.infer<typeof linkRecordSchema>;

export type LinkChanges = { remove: Link[]; create: Link[]; keep: Link[] };

const sameLink = (a: Link, b: Link): boolean => a.name === b.name && a.target === b.target;

export const linkChanges = (wanted: readonly Link[], recorded: readonly Link[]): LinkChanges => ({
  remove: recorded.filter((old) => !wanted.some((link) => sameLink(link, old))),
  create: wanted.filter((link) => !recorded.some((old) => sameLink(link, old))),
  keep: wanted.filter((link) => recorded.some((old) => sameLink(link, old))),
});

export const linksCurrent = (wanted: readonly Link[], recorded: readonly Link[]): boolean => {
  const changes = linkChanges(wanted, recorded);
  return changes.remove.length === 0 && changes.create.length === 0;
};
