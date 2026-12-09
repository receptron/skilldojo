import { renderTree } from "../core/render.ts";
import { buildTree } from "../core/tree.ts";
import { loadConfig } from "../io/config-store.ts";
import { output, type Command } from "./context.ts";
import { currentPlan } from "./plan.ts";

export const list: Command = async (context) => {
  const config = await loadConfig(context.home);
  const plan = await currentPlan(context.home, config);
  const pulled = new Map(
    plan.copies
      .filter((copy) => copy.pulledBy.length > 0)
      .map((copy) => [`${copy.source}/${copy.skill}`, copy.pulledBy]),
  );
  const tree = buildTree(config, pulled);
  return output({ sources: tree }, renderTree(tree));
};
