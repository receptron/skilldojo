import { withLock } from "../io/lock.ts";
import type { Command } from "./context.ts";

export const locked =
  (command: Command): Command =>
  (context, args) =>
    withLock(context.home, () => command(context, args));
