import { z } from "zod";
import type { Copy } from "./plan.ts";

export const MARKER_FILE = ".skllz-output.json";

export const appliedSchema = z.object({
  version: z.literal(1),
  plugin: z.string(),
  copies: z.array(z.object({ to: z.string(), source: z.string(), skill: z.string(), hash: z.string() })),
});

export type Applied = z.infer<typeof appliedSchema>;
export type OutputState = "not-applied" | "current" | "stale";

export const appliedRecord = (plugin: string, copies: readonly Copy[]): Applied => ({
  version: 1,
  plugin,
  copies: copies.map(({ to, source, skill, hash }) => ({ to, source, skill, hash })),
});

const fingerprint = (applied: Applied): string =>
  [
    applied.plugin,
    ...applied.copies.map((copy) => [copy.to, copy.source, copy.skill, copy.hash].join("\0")).sort(),
  ].join("\n");

export const outputState = (applied: Applied | null, plugin: string, copies: readonly Copy[]): OutputState => {
  if (applied === null) return "not-applied";
  return fingerprint(applied) === fingerprint(appliedRecord(plugin, copies)) ? "current" : "stale";
};

export const pluginManifest = (name: string): { name: string; description: string } => ({
  name,
  description: "Skills assembled by skllz from several sources",
});
