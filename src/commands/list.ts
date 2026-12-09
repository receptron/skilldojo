import { renderTree } from "../core/render.ts";
import { buildTree } from "../core/tree.ts";
import { loadConfig } from "../io/config-store.ts";
import { output, type Command } from "./context.ts";

export const list: Command = async (context) => {
  const tree = buildTree(await loadConfig(context.home));
  return output({ sources: tree }, renderTree(tree));
};
