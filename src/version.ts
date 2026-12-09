import { readFileSync } from "node:fs";

const hasVersion = (value: unknown): value is { version: string } =>
  typeof value === "object" && value !== null && "version" in value && typeof value.version === "string";

export const packageVersion = (): string => {
  const packageJson: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return hasVersion(packageJson) ? packageJson.version : "unknown";
};
