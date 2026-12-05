import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Resolve packages/contracts/schemas relative to apps/api/src/common/utils so TypeScript
// validates AI payloads against the exact same JSON Schema files used by Python.
const schemasDir = path.resolve(__dirname, "../../../../../packages/contracts/schemas");

function loadSchema(filename: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(schemasDir, filename), "utf-8")) as Record<
    string,
    unknown
  >;
}

// Configure Ajv for JSON Schema Draft 2020-12 with standard format validators (email, date-time, uri).
const ajv = new Ajv2020.default({ allErrors: true, strict: false });
addFormats.default(ajv);

const evidenceSchema = loadSchema("evidence-reference.v1.json");
const findingSchema = loadSchema("finding.v1.json");
const agentResultSchema = loadSchema("agent-result.v1.json");
const executionPlanSchema = loadSchema("execution-plan.v1.json");
const objectiveRequestSchema = loadSchema("objective-execution-request.v1.json");

// Register referenced sub-schemas before compiling top-level envelope validators.
ajv.addSchema(evidenceSchema, "evidence-reference.v1.json");
ajv.addSchema(findingSchema, "finding.v1.json");

/** Compiled Ajv validator for specialist AgentResult envelopes returned by the AI service. */
export const validateAgentResultContract = ajv.compile(agentResultSchema);
/** Compiled Ajv validator for bounded ExecutionPlan DAGs. */
export const validateExecutionPlanContract = ajv.compile(executionPlanSchema);
/** Compiled Ajv validator for outgoing ObjectiveExecutionRequest payloads. */
export const validateObjectiveExecutionRequestContract = ajv.compile(objectiveRequestSchema);
