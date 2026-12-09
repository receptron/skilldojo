#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { greeting } from "./hello.ts";

const packageJson: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const hasVersion = (value: unknown): value is { version: string } =>
  typeof value === "object" && value !== null && "version" in value && typeof value.version === "string";

console.log(greeting(hasVersion(packageJson) ? packageJson.version : "unknown"));
