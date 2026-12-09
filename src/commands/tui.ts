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
import { previewPanel, resultPanel, type ApplyOutcome } from "../core/tui-panel.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { loadConfig, saveConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { scanAllSources } from "../io/scan.ts";
import { openScreen, type Screen } from "../io/terminal.ts";
import { apply } from "./apply.ts";
import { output, type Command, type CommandOutput } from "./context.ts";

export type Session = {
  screen: Pick<Screen, "size" | "draw" | "nextKey">;
  save(config: Config, expected: Config): Promise<void>;
  preview(): Promise<ApplyOutcome>;
  apply(expected: Config): Promise<ApplyOutcome>;
};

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
  return isDirty(saved) ? saved : { ...saved, panel: previewPanel(await session.preview()) };
};

const appliedIn = async (state: TuiState, session: Session): Promise<TuiState> => {
  const outcome = await session.apply(state.saved);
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
  return runSession(await performed(next.state, next.effect, session), session);
};

export const summary = (start: Config, end: TuiState): string[] => {
  if (isDirty(end)) return ["quit without saving the last changes"];
  if (end.applied !== null && isDeepStrictEqual(end.applied, end.saved)) return ["saved, and the plugin written"];
  const unchanged = end.applied === null && isDeepStrictEqual(start, end.saved);
  return unchanged ? [] : ['saved; run "skllz apply" to write the plugin'];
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

const applyIn = (home: string, dryRun: boolean): Promise<CommandOutput> =>
  apply({ home, options: { json: false, yes: false, dryRun, reset: false } }, []);

export const applyUnchanged = (home: string, expected: Config): Promise<ApplyOutcome> =>
  outcomeOf(async () => {
    if (!isDeepStrictEqual(await loadConfig(home), expected)) throw new SkllzError(CHANGED_ON_DISK);
    return applyIn(home, false);
  });

const inTerminal = async (home: string, start: Config): Promise<TuiState> => {
  const { scanned, unreadable } = await scanAllSources(home, start);
  const screen = openScreen(process.stdin, process.stdout);
  try {
    return await runSession(initialState(start, scanned, unreadableMessage(unreadable)), {
      screen,
      save: saveUnchanged(home),
      preview: () => outcomeOf(() => applyIn(home, true)),
      apply: (expected) => applyUnchanged(home, expected),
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
