#!/usr/bin/env node
// PreToolUse guard for file edits. Exit 2 blocks the call. Only path fields are checked.
import { readFileSync } from "node:fs";

let input = {};
try { input = JSON.parse(readFileSync(0, "utf8")); } catch { process.exit(0); }
const ti = input.tool_input ?? input;
const paths = [ti.file_path, ti.path, ti.notebook_path].filter((p) => typeof p === "string");
const blocked = /(^|\/)\.env(\.(?!example$)[\w-]+)?$|(^|\/)\.git(\/|$)/;

for (const raw of paths) {
  const p = raw.replaceAll("\\", "/");
  if (blocked.test(p)) {
    console.error(`Blocked by project rules: '${raw}' is protected (env files, .git/). Ask the developer to edit it.`);
    process.exit(2);
  }
}
