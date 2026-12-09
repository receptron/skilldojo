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
  type TuiState,
} from "../core/tui.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { loadConfig, saveConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { scanAllSources } from "../io/scan.ts";
import { openScreen, type Screen } from "../io/terminal.ts";
import { output, type Command } from "./context.ts";

export type Session = {
  screen: Pick<Screen, "size" | "draw" | "nextKey">;
  save(config: Config, expected: Config): Promise<void>;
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
    return saveFailed(state, error instanceof SkllzError ? error.message : errorMessage(error));
  }
};

export const runSession = async (before: TuiState, session: Session): Promise<TuiState> => {
  const size = session.screen.size();
  const state = scrolled(before, size);
  session.screen.draw(render(state, size));
  const key = keyOf(await session.screen.nextKey());
  if (key === null) return runSession(state, session);
  const next = step(state, key);
  if (next.effect === "exit") return next.state;
  return runSession(next.effect === "save" ? await saveIn(next.state, session) : next.state, session);
};

const summary = (start: Config, end: TuiState): string[] => {
  if (isDirty(end)) return ["quit without saving the last changes"];
  return isDeepStrictEqual(start, end.saved) ? [] : ['saved; run "skllz apply" to write the plugin'];
};

const unreadableMessage = (unreadable: readonly string[]): string =>
  unreadable.length === 0 ? "" : `could not read ${unreadable.join("; ")}: what it pulls in is not shown`;

const inTerminal = async (home: string, start: Config): Promise<TuiState> => {
  const { scanned, unreadable } = await scanAllSources(home, start);
  const screen = openScreen(process.stdin, process.stdout);
  try {
    return await runSession(initialState(start, scanned, unreadableMessage(unreadable)), {
      screen,
      save: saveUnchanged(home),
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
