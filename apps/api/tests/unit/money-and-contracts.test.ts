import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateAgentResultContract } from "../../src/common/utils/contracts.js";
import { diffMoney, multiplyMoney, percentageDelta, sumMoney } from "../../src/common/utils/money.js";
import { sanitizeFileName, validateFileSignature } from "../../src/modules/documents/documents.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Deterministic Money Utilities", () => {
  it("computes exact decimal line totals without floating point drift", () => {
    expect(multiplyMoney("0.1", "0.2")).toBe("0.02");
    expect(multiplyMoney(3, "125000.50")).toBe("375001.50");
    expect(sumMoney(["100000.10", "25000.20", "0.30"])).toBe("125000.60");
    expect(diffMoney("150000.00", "125000.00")).toBe("25000.00");
    expect(percentageDelta("150000.00", "125000.00")).toBe(20);
  });
});

describe("Shared JSON Schema Contract Validation", () => {
  it("validates the canonical switchgear agent result example", () => {
    const examplePath = path.resolve(
      __dirname,
      "../../../../packages/contracts/examples/agent-result.switchgear.json",
    );
    const sample = JSON.parse(readFileSync(examplePath, "utf-8"));
    const ok = validateAgentResultContract(sample);
    expect(ok).toBe(true);
  });

  it("rejects an agent result with out-of-range confidence or unknown fields", () => {
    const invalid = {
      schemaVersion: "1.0",
      taskId: "t1",
      objectiveId: "o1",
      projectId: "p1",
      packageId: "pk1",
      agentId: "BID_ANALYSIS",
      agentVersion: "1.0.0",
      status: "SUCCEEDED",
      summary: "bad",
      findings: [
        {
          findingId: "f1",
          category: "COMMERCIAL_COMPARISON",
          subject: "Price",
          claim: "Claim",
          assessment: "COMPLIANT",
          severity: "INFO",
          confidence: 1.5, // invalid > 1
          evidence: [],
          requiresHumanReview: false,
        },
      ],
      warnings: [],
      unknowns: [],
      requiresHumanReview: false,
      executionMetadata: {
        provider: "mock",
        model: "m",
        promptVersion: "v1",
        durationMs: 1,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      },
    };
    expect(validateAgentResultContract(invalid)).toBe(false);
  });
});

describe("Document Security Validation", () => {
  it("sanitizes filenames and rejects unsupported extensions", () => {
    expect(sanitizeFileName("../specs/480V Switchgear Spec.pdf")).toBe("480V_Switchgear_Spec.pdf");
    expect(() => sanitizeFileName("payload.exe")).toThrow();
  });

  it("rejects an executable masquerading as a PDF", async () => {
    const fakePdf = Buffer.from("MZ\x90\x00This is an EXE header");
    await expect(
      validateFileSignature(fakePdf, "spec.pdf", "application/pdf"),
    ).rejects.toThrow();
  });

  it("accepts a valid PDF signature", async () => {
    const validPdfHeader = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF");
    await expect(
      validateFileSignature(validPdfHeader, "spec.pdf", "application/pdf"),
    ).resolves.toBeUndefined();
  });
});
