import { loadConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { pendingRecovery, recoverOutput, writeOutput } from "../io/output.ts";
import { readOwner } from "../io/owned.ts";
import { outputDir } from "../io/paths.ts";
import { SkllzError } from "../errors.ts";
import { output, type Command } from "./context.ts";
import { currentPlan, planWarnings, rootOf } from "./plan.ts";

const applyLocked: Command = async (context) => {
  const config = await loadConfig(context.home);
  const plan = await currentPlan(context.home, config);
  if (plan.collisions.length > 0) {
    const detail = plan.collisions.map((collision) => `${collision.to} (${collision.from.join(", ")})`).join("; ");
    throw new SkllzError(
      `two skills would share a name: ${detail}. Turn one off, or rename one with "as" in the config`,
    );
  }
  const outDir = outputDir(config.plugin.outDir);
  const recovered = context.options.dryRun ? await pendingRecovery(outDir) : await recoverOutput(outDir);
  const owner = await readOwner(outDir);
  if (owner.kind === "foreign")
    throw new SkllzError(`${outDir} exists and was not written by skllz; refusing to replace it`);
  const warnings = [...recovered, ...(context.options.yes ? [] : await planWarnings(config, plan, true))];
  const data = { plugin: config.plugin.name, outDir, dryRun: context.options.dryRun, plan };
  if (context.options.dryRun)
    return output(
      data,
      [
        `would write ${plan.copies.length} skill(s) to ${outDir}`,
        ...plan.copies.map((copy) => `  ${copy.to}  <- ${copy.source}/${copy.skill}`),
      ],
      warnings,
    );
  await writeOutput(outDir, config.plugin.name, plan.copies, rootOf(context.home, config));
  return output(
    data,
    [
      `wrote ${plan.copies.length} skill(s) to ${outDir}`,
      `Claude Code loads it in the next session as ${config.plugin.name}@skills-dir`,
    ],
    warnings,
  );
};

export const apply: Command = (context, args) => withLock(context.home, () => applyLocked(context, args));
