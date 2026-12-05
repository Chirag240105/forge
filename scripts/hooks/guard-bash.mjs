#!/usr/bin/env node
// PreToolUse guard for shell commands. Does not deny: asks the developer to confirm.
import { readFileSync } from "node:fs";

let input = {};
try { input = JSON.parse(readFileSync(0, "utf8")); } catch { process.exit(0); }
const cmd = (input.tool_input ?? input).command;
if (!cmd) process.exit(0);

const at = "(^|[;&|(]|\\s)";
const git = `${at}git\\s+(-C\\s+\\S+\\s+)?`;
const rules = [
  [`${git}push(\\s|$)`, "git push needs approval."],
  [`${git}(merge|rebase)(\\s|$)`, "git merge or rebase needs approval."],
  [`${git}(reset\\s+--hard|clean\\s+-\\w*f|checkout\\s+--\\s|branch\\s+-D)`, "Destructive git command needs approval."],
  [`${at}gh\\s+(pr|release)\\s+(create|merge|edit|close)`, "Opening or merging a PR needs approval."],
  [`${at}aws\\s`, "AWS commands can cost money. The budget is USD 100."],
  [`${at}(npm|pnpm|yarn)\\s+publish`, "Publishing needs approval."],
  [`${at}(npm\\s+(install|i|add|ci)|pip3?\\s+install|sudo\\s|dnf\\s+install)`, "Installs need approval. Prefer scripts/install/."],
  [`${at}rm\\s+(-\\w*r\\w*f|-\\w*f\\w*r|--recursive)`, "Recursive delete needs approval."],
];

const hit = rules.find(([pattern]) => new RegExp(pattern).test(cmd));
if (hit) {
  console.log(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: hit[1] },
  }));
}
