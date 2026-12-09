export class SkllzError extends Error {
  override name = "SkllzError";
}

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
