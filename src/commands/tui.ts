import { isDeepStrictEqual } from "node:util";
import type { Config } from "../core/config.ts";
import {
  initialState,
  isDirty,
  keyOf,
  render,
  saveFailed,
  savedState,
  scrolled,
  step,
  type Effect,
  type TuiState,
} from "../core/tui.ts";
import type { ApplyPlan } from "../core/plan.ts";
import { previewPanel, resultPanel, type ApplyOutcome } from "../core/tui-panel.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { loadConfig, saveConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { scanAllSources } from "../io/scan.ts";
import { openScreen, type Screen } from "../io/terminal.ts";
import { prepareApply, previewOutput, writePrepared } from "./apply.ts";
import { output, type Command, type CommandOutput, type Context } from "./context.ts";
import { APPLY_NOTE } from "../core/notes.ts";

export type Session = {
  screen: Pick<Screen, "size" | "draw" | "nextKey" | "drop">;
  save(config: Config, expected: Config): Promise<void>;
  preview(): Promise<Previewed>;
  apply(expected: Config, plan: ApplyPlan): Promise<ApplyOutcome>;
};

export type Previewed = { outcome: ApplyOutcome; plan: ApplyPlan | null };

const SOURCES_CHANGED = "what apply would write changed since it was shown (a source changed); press a to look again";

const CHANGED_ON_DISK =
  "the configuration changed on disk since it was read here (another skllz ran); quit and run skllz tui again";

export const saveUnchanged =
  (home: string) =>
  (config: Config, expected: Config): Promise<void> =>
    withLock(home, async () => {
      if (!isDeepStrictEqual(await loadConfig(home), expected)) throw new SkllzError(CHANGED_ON_DISK);
      await saveConfig(home, config);
    });

const saveIn = async (state: TuiState, session: Session): Promise<TuiState> => {
  try {
    await session.save(state.config, state.saved);
    return savedState(state);
  } catch (error) {
    return saveFailed(state, messageOf(error));
  }
};

const previewIn = async (state: TuiState, session: Session): Promise<TuiState> => {
  const saved = isDirty(state) ? await saveIn(state, session) : state;
  if (isDirty(saved)) return saved;
  const { outcome, plan } = await session.preview();
  return { ...saved, panel: previewPanel(outcome, plan) };
};

const appliedIn = async (state: TuiState, session: Session): Promise<TuiState> => {
  const plan = state.panel?.kind === "preview" ? state.panel.plan : null;
  if (plan === null) return state;
  const outcome = await session.apply(state.saved, plan);
  return { ...state, panel: resultPanel(outcome), applied: outcome.ok ? state.saved : state.applied };
};

const performed = async (state: TuiState, effect: Effect, session: Session): Promise<TuiState> => {
  if (effect === "save") return saveIn(state, session);
  if (effect === "preview") return previewIn(state, session);
  if (effect === "apply") return appliedIn(state, session);
  return state;
};

export const runSession = async (before: TuiState, session: Session): Promise<TuiState> => {
  const size = session.screen.size();
  const state = scrolled(before, size);
  session.screen.draw(render(state, size));
  const key = keyOf(await session.screen.nextKey());
  if (key === null) return runSession(state, session);
  const next = step(state, key);
  if (next.effect === "exit") return next.state;
  if (next.effect === "none") return runSession(next.state, session);
  const after = await performed(next.state, next.effect, session);
  session.screen.drop();
  return runSession(after, session);
};

export const summary = (start: Config, end: TuiState): string[] => {
  if (isDirty(end)) return ["quit without saving the last changes"];
  if (end.applied !== null && isDeepStrictEqual(end.applied, end.saved)) return ["saved, and applied"];
  const unchanged = end.applied === null && isDeepStrictEqual(start, end.saved);
  return unchanged ? [] : [`saved; ${APPLY_NOTE}`];
};

const unreadableMessage = (unreadable: readonly string[]): string =>
  unreadable.length === 0 ? "" : `could not read ${unreadable.join("; ")}: what it pulls in is not shown`;

const messageOf = (error: unknown): string => (error instanceof SkllzError ? error.message : errorMessage(error));

const outcomeOf = async (run: () => Promise<CommandOutput>): Promise<ApplyOutcome> => {
  try {
    const { lines, warnings, notes } = await run();
    return { ok: true, lines, warnings, notes };
  } catch (error) {
    return { ok: false, error: messageOf(error) };
  }
};

const viewContext = (home: string, dryRun: boolean): Context => ({
  home,
  options: { json: false, yes: false, dryRun, reset: false },
});

export const previewForView = async (home: string): Promise<Previewed> => {
  try {
    const prepared = await withLock(home, async () => prepareApply(viewContext(home, true), await loadConfig(home)));
    const { lines, warnings, notes } = previewOutput(prepared);
    return { outcome: { ok: true, lines, warnings, notes }, plan: prepared.plan };
  } catch (error) {
    return { outcome: { ok: false, error: messageOf(error) }, plan: null };
  }
};

export const applyUnchanged = (home: string, expected: Config, plan: ApplyPlan): Promise<ApplyOutcome> =>
  outcomeOf(() =>
    withLock(home, async () => {
      const config = await loadConfig(home);
      if (!isDeepStrictEqual(config, expected)) throw new SkllzError(CHANGED_ON_DISK);
      const prepared = await prepareApply(viewContext(home, false), config);
      if (!isDeepStrictEqual(prepared.plan, plan)) throw new SkllzError(SOURCES_CHANGED);
      return writePrepared(viewContext(home, false), prepared);
    }),
  );

const inTerminal = async (home: string, start: Config): Promise<TuiState> => {
  const { scanned, unreadable } = await scanAllSources(home, start);
  const screen = openScreen(process.stdin, process.stdout);
  try {
    return await runSession(initialState(start, scanned, unreadableMessage(unreadable)), {
      screen,
      save: saveUnchanged(home),
      preview: () => previewForView(home),
      apply: (expected, plan) => applyUnchanged(home, expected, plan),
    });
  } finally {
    screen.close();
  }
};

export const tui: Command = async (context) => {
  if (context.options.json) throw new SkllzError('skllz tui is interactive; "skllz list --json" gives the same tree');
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new SkllzError("skllz tui needs a terminal");
  const start = await loadConfig(context.home);
  const end = await inTerminal(context.home, start);
  return output({ saved: !isDeepStrictEqual(start, end.saved) }, summary(start, end));
};
