import { z } from "zod";
import type { Selected } from "./closure.ts";
import { outputKey } from "./manifest.ts";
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

export const renameClashes = <T extends Named>(
  all: readonly T[],
  taken: ReadonlySet<string>,
): { named: T[]; renamed: Renamed[] } => {
  const clashes = clashing(all, taken);
  const pairs = all.map((item) => ({ item, to: item.explicit || !clashes(item) ? item.to : fallbackName(item) }));
  return {
    named: pairs.map(({ item, to }) => ({ ...item, to })),
    renamed: pairs
      .filter(({ item, to }) => to !== item.to)
      .map(({ item, to }) => ({ key: `${item.source}/${item.skill}`, from: item.to, to })),
  };
};

export const linkSchema = z.object({
  name: z.string().min(1),
  target: z.string().min(1),
  source: z.string(),
  skill: z.string(),
});
export const linkRecordSchema = z.object({ version: z.literal(1), links: z.array(linkSchema) });
export type Link = z.infer<typeof linkSchema>;
export type LinkRecord = z.infer<typeof linkRecordSchema>;

export type LinkChanges = { remove: Link[]; create: Link[]; keep: Link[] };

const sameLink = (a: Link, b: Link): boolean => outputKey(a.name) === outputKey(b.name) && a.target === b.target;

export const linkChanges = (wanted: readonly Link[], recorded: readonly Link[]): LinkChanges => ({
  remove: recorded.filter((old) => !wanted.some((link) => sameLink(link, old))),
  create: wanted.filter((link) => !recorded.some((old) => sameLink(link, old))),
  keep: wanted.filter((link) => recorded.some((old) => sameLink(link, old))),
});

export const linksCurrent = (wanted: readonly Link[], recorded: readonly Link[]): boolean => {
  const changes = linkChanges(wanted, recorded);
  return changes.remove.length === 0 && changes.create.length === 0;
};
