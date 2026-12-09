import { z } from "zod";
import type { Copy, FileCopy } from "./plan.ts";

export const MARKER_FILE = ".skllz-output.json";

export const appliedSchema = z.object({
  version: z.literal(1),
  plugin: z.string(),
  copies: z.array(
    z.object({
      to: z.string(),
      source: z.string(),
      skill: z.string(),
      hash: z.string(),
      pulledBy: z.array(z.string()).default([]),
    }),
  ),
  files: z.array(z.object({ to: z.string(), source: z.string(), from: z.string(), hash: z.string() })).default([]),
});

export type Applied = z.infer<typeof appliedSchema>;
export type OutputState = "not-applied" | "current" | "stale";

export type Planned = { copies: readonly Copy[]; files: readonly FileCopy[] };

export const appliedRecord = (plugin: string, { copies, files }: Planned): Applied => ({
  version: 1,
  plugin,
  copies: copies.map(({ to, source, skill, hash, pulledBy }) => ({ to, source, skill, hash, pulledBy })),
  files: files.map(({ to, source, from, hash }) => ({ to, source, from, hash })),
});

const fingerprint = (applied: Applied): string =>
  [
    applied.plugin,
    ...applied.copies
      .map((copy) => ["skill", copy.to, copy.source, copy.skill, copy.hash, copy.pulledBy.join(",")].join("\0"))
      .sort(),
    ...applied.files.map((file) => ["file", file.to, file.source, file.from, file.hash].join("\0")).sort(),
  ].join("\n");

export const outputState = (applied: Applied | null, plugin: string, planned: Planned): OutputState => {
  if (applied === null) return "not-applied";
  return fingerprint(applied) === fingerprint(appliedRecord(plugin, planned)) ? "current" : "stale";
};

export const pluginManifest = (name: string): { name: string; description: string } => ({
  name,
  description: "Skills assembled by skllz from several sources",
});
