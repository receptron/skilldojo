import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const FAKE = `
const fs = require("node:fs");
const [state, calls] = [process.env.FAKE_STATE, process.env.FAKE_CALLS];
const args = process.argv.slice(2);
fs.appendFileSync(calls, JSON.stringify(args) + "\\n");
const plugins = JSON.parse(fs.readFileSync(state, "utf8"));
const breakRecord = () => { fs.rmSync(process.env.FAKE_RECORD); fs.mkdirSync(process.env.FAKE_RECORD); fs.writeFileSync(process.env.FAKE_RECORD + "/x", ""); };
if (args.join(" ") === "plugin list --json" && process.env.FAKE_BREAK_ON_LIST) breakRecord();
if (args.join(" ") === "plugin list --json" && process.env.FAKE_GARBAGE) { process.stdout.write("Loading…"); process.exit(0); }
if (args.join(" ") === "plugin list --json") { process.stdout.write(JSON.stringify(plugins)); process.exit(0); }
const [, kind, flag, scope, id] = args;
const recordFile = process.env.FAKE_RECORD;
const seen = recordFile && fs.existsSync(recordFile) ? JSON.parse(fs.readFileSync(recordFile, "utf8")).plugins : [];
fs.appendFileSync(calls + ".record", JSON.stringify(seen) + "\\n");
if (process.env.FAKE_BREAK_RECORD) breakRecord();
const found = plugins.find((p) => p.id === id && p.scope === scope);
if (!["disable", "enable"].includes(kind) || flag !== "--scope" || !found) process.exit(9);
if (id === process.env.FAKE_FAIL) { process.stderr.write("simulated failure"); process.exit(1); }
found.enabled = kind === "enable";
fs.writeFileSync(state, JSON.stringify(plugins));
`;

export const writeFakeClaude = (bin: string): void => {
  mkdirSync(bin, { recursive: true });
  const script = path.join(bin, "fake-claude.cjs");
  writeFileSync(script, FAKE);
  if (process.platform === "win32") {
    writeFileSync(path.join(bin, "claude.cmd"), `@"${process.execPath}" "${script}" %*\r\n`);
    return;
  }
  writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  chmodSync(path.join(bin, "claude"), 0o755);
};
