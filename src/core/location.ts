import { isValidName } from "./names.ts";
import { fail, ok, type Result } from "./result.ts";

const URL_FORM = /^(?:https?|git|ssh|file):\/\//;
const SCP_FORM = /^[\w.-]+@[\w.-]+:/;

export const isGitLocation = (location: string): boolean => URL_FORM.test(location) || SCP_FORM.test(location);

const lastSegment = (location: string): string => {
  const trimmed = location.replace(/[\\/]+$/, "");
  return trimmed.split(/[\\/:]/).pop() ?? "";
};

export const defaultSourceName = (location: string): Result<string> => {
  const name = lastSegment(location).replace(/\.git$/, "");
  if (isValidName(name)) return ok(name);
  return fail(`cannot name a source after "${location}"; pass --name`);
};
