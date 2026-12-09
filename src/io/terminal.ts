import { emitKeypressEvents } from "node:readline";
import { RESIZE_KEY, type KeyPress, type Size } from "../core/tui.ts";

export type TerminalInput = NodeJS.ReadableStream & { setRawMode(mode: boolean): unknown };
export type TerminalOutput = NodeJS.WritableStream & { rows?: number; columns?: number } & NodeJS.EventEmitter;

export type Screen = {
  size(): Size;
  draw(lines: readonly string[]): void;
  nextKey(): Promise<KeyPress>;
  drop(): void;
  close(): void;
};

const ENTER = "\x1b[?1049h\x1b[?25l";
const LEAVE = "\x1b[?25h\x1b[?1049l";
const HOME_AND_CLEAR = "\x1b[H\x1b[2J";
const RESIZED: KeyPress = { name: RESIZE_KEY };
const FALLBACK_SIZE: Size = { rows: 24, columns: 80 };

const known = (value: number | undefined, fallback: number): number =>
  value !== undefined && value > 0 ? value : fallback;

type Queue = { pressed: KeyPress[]; waiting: ((press: KeyPress) => void)[] };

const deliver = (queue: Queue, press: KeyPress): void => {
  const waiter = queue.waiting.shift();
  if (waiter === undefined) queue.pressed.push(press);
  else waiter(press);
};

const nextFrom = (queue: Queue): Promise<KeyPress> => {
  const ready = queue.pressed.shift();
  return ready === undefined ? new Promise((resolve) => queue.waiting.push(resolve)) : Promise.resolve(ready);
};

const attempt = (step: () => unknown): unknown[] => {
  try {
    step();
    return [];
  } catch (error) {
    return [error];
  }
};

const runAll = (steps: readonly (() => unknown)[]): void => {
  const [first] = steps.flatMap(attempt);
  if (first !== undefined) throw first;
};

const restorer = (input: TerminalInput, output: TerminalOutput, detach: () => void): (() => void) => {
  const state = { closed: false };
  return () => {
    if (state.closed) return;
    state.closed = true;
    runAll([detach, () => input.setRawMode(false), () => input.pause(), () => output.write(LEAVE)]);
  };
};

const start = (input: TerminalInput, output: TerminalOutput, close: () => void): void => {
  try {
    input.setRawMode(true);
    input.resume();
    output.write(ENTER);
  } catch (error) {
    try {
      close();
    } catch {
      // the setup error is the one worth reporting
    }
    throw error;
  }
};

export const openScreen = (input: TerminalInput, output: TerminalOutput): Screen => {
  const queue: Queue = { pressed: [], waiting: [] };
  const onKey = (_text: string | undefined, press: KeyPress | undefined) => deliver(queue, press ?? {});
  const onResize = () => deliver(queue, RESIZED);
  emitKeypressEvents(input);
  input.on("keypress", onKey);
  output.on("resize", onResize);
  const close = restorer(input, output, () => {
    input.off("keypress", onKey);
    output.off("resize", onResize);
    process.off("exit", close);
  });
  process.on("exit", close);
  start(input, output, close);
  return {
    size: () => ({
      rows: known(output.rows, FALLBACK_SIZE.rows),
      columns: known(output.columns, FALLBACK_SIZE.columns),
    }),
    draw: (lines) => output.write(`${HOME_AND_CLEAR}${lines.join("\r\n")}`),
    nextKey: () => nextFrom(queue),
    drop: () => queue.pressed.splice(0),
    close,
  };
};
