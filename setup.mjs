// Cross-platform dependency installer. Run from the forge folder: node setup.mjs
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.join(root, "apps", "api");
const aiDir = path.join(root, "apps", "ai");
const isWindows = process.platform === "win32";

const run = (command, cwd) => {
  console.log(`\n> ${command}`);
  execSync(command, { cwd, stdio: "inherit" });
};

// A major version is pinned only where a newer major could change behaviour.
// npm records the resolved versions in package.json and package-lock.json.
const runtime = [
  "express@5", "mongodb", "zod@4", "ajv@8", "ajv-formats",
  "@aws-sdk/client-s3", "@aws-sdk/s3-request-presigner",
  "jose", "argon2", "helmet", "cors", "express-rate-limit",
  "pino", "pino-http", "file-type", "decimal.js",
  "@asteasolutions/zod-to-openapi",
];

// TypeScript stays on 6.x because typescript-eslint did not support 7.0.
const dev = [
  "typescript@~6.0", "tsx", "vitest", "supertest",
  "@types/node@26", "@types/express@5", "@types/cors", "@types/supertest",
  "eslint", "@eslint/js", "typescript-eslint", "prettier",
];

const quote = (list) => list.map((item) => `"${item}"`).join(" ");

run(`npm install ${quote(runtime)}`, apiDir);
run(`npm install --save-dev ${quote(dev)}`, apiDir);

const python = isWindows ? "py -3.13" : "python3.13";
if (!existsSync(path.join(aiDir, ".venv"))) {
  run(`${python} -m venv .venv`, aiDir);
}

const venvPython = isWindows ? ".venv\\Scripts\\python.exe" : ".venv/bin/python";
run(`${venvPython} -m pip install --upgrade pip`, aiDir);
run(`${venvPython} -m pip install -e ".[dev]"`, aiDir);

console.log("\nAll libraries installed.");
