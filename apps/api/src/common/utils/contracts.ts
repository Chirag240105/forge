import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Resolve packages/contracts/schemas from apps/api/src/common/utils
const schemasDir = path.resolve(__dirname, "../../../../../packages/contracts/schemas");

function loadSchema(filename: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(schemasDir, filename), "utf-8")) as Record<
    string,
    unknown
  >;
}

const ajv = new Ajv2020.default({ allErrors: true, strict: false });
addFormats.default(ajv);

const evidenceSchema = loadSchema("evidence-reference.v1.json");
const findingSchema = loadSchema("finding.v1.json");
const agentResultSchema = loadSchema("agent-result.v1.json");
const executionPlanSchema = loadSchema("execution-plan.v1.json");
const objectiveRequestSchema = loadSchema("objective-execution-request.v1.json");

ajv.addSchema(evidenceSchema, "evidence-reference.v1.json");
ajv.addSchema(findingSchema, "finding.v1.json");

export const validateAgentResultContract = ajv.compile(agentResultSchema);
export const validateExecutionPlanContract = ajv.compile(executionPlanSchema);
export const validateObjectiveExecutionRequestContract = ajv.compile(objectiveRequestSchema);
