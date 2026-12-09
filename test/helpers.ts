import { defaultConfig, type Config, type Source } from "../src/core/config.ts";

export const source = (overrides: Partial<Source> = {}): Source => ({
  kind: "git",
  location: "https://example.com/a.git",
  skillsDir: "skills",
  enabled: true,
  newSkills: "off",
  skills: {},
  lastScan: {},
  ...overrides,
});

export const configWith = (sources: Record<string, Source>): Config => ({ ...defaultConfig(), sources });
