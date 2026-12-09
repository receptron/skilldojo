import { outputKey } from "./manifest.ts";

export type NodeKind = "folder" | "file" | "skill";
export type OutputNode = { path: string; kind: NodeKind; identity: string };
export type Clash = { path: string; kind: "skills" | "files"; from: string[] };

const ancestorsOf = (path: string): string[] => {
  const segments = path.split("/");
  return segments.slice(0, -1).map((__segment, index) => segments.slice(0, index + 1).join("/"));
};

export const withAncestors = (node: OutputNode): OutputNode[] => [
  ...ancestorsOf(node.path).map((path): OutputNode => ({ path, kind: "folder", identity: node.identity })),
  node,
];

const isPermitted = (group: readonly OutputNode[]): boolean => {
  if (group.every((node) => node.kind === "folder")) return true;
  const [first] = group;
  return group.every((node) => node.kind === first?.kind && node.identity === first.identity);
};

const clashOf = (group: readonly OutputNode[]): Clash => {
  const owners = group.filter((node) => node.kind !== "folder");
  return {
    path: owners[0]?.path ?? group[0]?.path ?? "",
    kind: group.every((node) => node.kind === "skill") ? "skills" : "files",
    from: [...new Set(group.map((node) => node.identity))].sort(),
  };
};

export const clashesOf = (nodes: readonly OutputNode[]): Clash[] =>
  [...Map.groupBy(nodes, (node) => outputKey(node.path)).values()]
    .filter((group) => !isPermitted(group))
    .map(clashOf)
    .sort((a, b) => a.path.localeCompare(b.path));
