import { posix } from "node:path";
import { z } from "zod";
import { joinDir, relativeDir, type Origin, type Wanted } from "./imported.ts";
import { isValidName } from "./names.ts";
import { fail, ok, type Result } from "./result.ts";

const marketplaceSourceSchema = z.union([
  z.object({ source: z.literal("github"), repo: z.string().min(1), ref: z.string().min(1).optional() }),
  z.object({ source: z.literal("git"), url: z.string().min(1), ref: z.string().min(1).optional() }),
  z.object({ source: z.literal("directory"), path: z.string().min(1) }),
  z.object({ source: z.string() }).loose(),
]);

const knownMarketplaceSchema = z.object({ source: marketplaceSourceSchema }).loose();
export const knownMarketplacesSchema = z.record(z.string(), knownMarketplaceSchema);
export type KnownMarketplaces = z.infer<typeof knownMarketplacesSchema>;

const pluginSourceSchema = z.union([
  z.string().min(1),
  z.object({ source: z.literal("github"), repo: z.string().min(1), ref: z.string().min(1).optional() }),
  z.object({ source: z.literal("url"), url: z.string().min(1), ref: z.string().min(1).optional() }),
  z.object({
    source: z.literal("git-subdir"),
    url: z.string().min(1),
    path: z.string().min(1),
    ref: z.string().min(1).optional(),
  }),
  z.object({ source: z.string() }).loose(),
]);

const pluginEntrySchema = z
  .object({ name: z.string().min(1), source: pluginSourceSchema, skills: z.array(z.string().min(1)).optional() })
  .loose();
export const marketplaceManifestSchema = z.object({ plugins: z.array(pluginEntrySchema) }).loose();
export type MarketplaceManifest = z.infer<typeof marketplaceManifestSchema>;
type PluginEntry = z.infer<typeof pluginEntrySchema>;

type Repository = { kind: Origin["kind"]; location: string; ref?: string; dir: string };

const githubUrl = (repo: string): string => `https://github.com/${repo}.git`;
const withRef = (ref: string | undefined): { ref?: string } => (ref === undefined ? {} : { ref });

export const splitPluginId = (id: string): Result<{ plugin: string; marketplace: string }> => {
  const at = id.lastIndexOf("@");
  if (at <= 0 || at === id.length - 1) return fail(`${id}: expected <plugin>@<marketplace>`);
  return ok({ plugin: id.slice(0, at), marketplace: id.slice(at + 1) });
};

const marketplaceRepository = (known: KnownMarketplaces[string]): Repository | null => {
  const source = known.source;
  if (source.source === "github" && "repo" in source && typeof source.repo === "string")
    return { kind: "git", location: githubUrl(source.repo), ...withRef(stringRef(source)), dir: "" };
  if (source.source === "git" && "url" in source && typeof source.url === "string")
    return { kind: "git", location: source.url, ...withRef(stringRef(source)), dir: "" };
  if (source.source === "directory" && "path" in source && typeof source.path === "string")
    return { kind: "path", location: source.path, dir: "" };
  return null;
};

const stringRef = (source: object): string | undefined =>
  "ref" in source && typeof source.ref === "string" ? source.ref : undefined;

const inMarketplace = (relative: string, marketplace: Repository | null): Result<Repository> => {
  if (marketplace === null) return fail("its marketplace is not a git repository or a local folder");
  const dir = relativeDir(relative);
  if (dir === null) return fail(`its path ${relative} leaves the marketplace`);
  return ok({ ...marketplace, dir: joinDir(marketplace.dir, dir) });
};

const objectRepository = (source: Exclude<PluginEntry["source"], string>): Result<Repository> => {
  const ref = withRef(stringRef(source));
  if (source.source === "github" && "repo" in source && typeof source.repo === "string")
    return ok({ kind: "git", location: githubUrl(source.repo), ...ref, dir: "" });
  if (source.source === "url" && "url" in source && typeof source.url === "string")
    return ok({ kind: "git", location: source.url, ...ref, dir: "" });
  if (source.source === "git-subdir" && "url" in source && "path" in source && typeof source.url === "string") {
    const dir = typeof source.path === "string" ? relativeDir(source.path) : null;
    return dir === null
      ? fail("its path leaves the repository")
      : ok({ kind: "git", location: source.url, ...ref, dir });
  }
  return fail(`its source type "${source.source}" is not a git repository`);
};

const pluginRepository = (entry: PluginEntry, marketplace: Repository | null): Result<Repository> =>
  typeof entry.source === "string" ? inMarketplace(entry.source, marketplace) : objectRepository(entry.source);

const listedSkills = (paths: readonly string[]): Result<{ parent: string; only: Wanted[] }> => {
  const dirs = paths.map(relativeDir);
  if (dirs.some((dir) => dir === null || dir === "")) return fail("it lists a skill outside the plugin");
  const valid = dirs.filter((dir): dir is string => dir !== null);
  const parents = new Set(valid.map((dir) => posix.dirname(dir)));
  if (parents.size !== 1) return fail("its listed skills are in more than one folder");
  const [parent = "."] = [...parents];
  return ok({ parent: parent === "." ? "" : parent, only: valid.map((dir) => ({ name: posix.basename(dir) })) });
};

const originOf = (name: string, repository: Repository, entry: PluginEntry): Result<Origin> => {
  const { dir, ...where } = repository;
  if (entry.skills === undefined) return ok({ name, ...where, skillsDir: joinDir(dir, "skills") });
  const listed = listedSkills(entry.skills);
  if (!listed.ok) return listed;
  return ok({ name, ...where, skillsDir: joinDir(dir, listed.value.parent), only: listed.value.only });
};

export const pluginOrigin = (
  id: string,
  known: KnownMarketplaces,
  manifest: MarketplaceManifest | null,
): Result<Origin> => {
  const split = splitPluginId(id);
  if (!split.ok) return split;
  const { plugin, marketplace } = split.value;
  if (!isValidName(plugin)) return fail(`${id}: "${plugin}" cannot name a source`);
  const market = known[marketplace];
  if (market === undefined) return fail(`${id}: marketplace "${marketplace}" is not in known_marketplaces.json`);
  const entry = manifest?.plugins.find((candidate) => candidate.name === plugin);
  if (entry === undefined) return fail(`${id}: not listed in the marketplace's marketplace.json`);
  const repository = pluginRepository(entry, marketplaceRepository(market));
  if (!repository.ok) return fail(`${id}: ${repository.error}`);
  const origin = originOf(plugin, repository.value, entry);
  return origin.ok ? origin : fail(`${id}: ${origin.error}`);
};
