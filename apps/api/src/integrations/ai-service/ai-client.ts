import { getEnv } from "../../config/env.js";
import { ServiceUnavailableError } from "../../common/errors/app-error.js";

export interface DocumentProcessingPayload {
  correlationId: string;
  organizationId: string;
  projectId: string;
  documentId: string;
  documentVersionId: string;
  fileName: string;
  mimeType: string;
  contentBase64?: string;
  s3Bucket?: string;
  s3Key?: string;
}

export interface DocumentProcessingResponse {
  documentId: string;
  documentVersionId: string;
  status: "READY" | "FAILED";
  pageCount: number;
  extractedText: string;
  pages: Array<{ page: number; section?: string; text: string }>;
  warnings: string[];
}

export interface ObjectiveExecutionPayload {
  schemaVersion: "1.0";
  correlationId: string;
  organizationId: string;
  projectId: string;
  packageId: string;
  objectiveId: string;
  executionId: string;
  rawRequest: string;
  constraints: Record<string, unknown>;
  packageContext: Record<string, unknown>;
  authorizedDocuments: Array<{
    documentId: string;
    documentVersionId: string;
    name: string;
    documentType: string;
    vendorId?: string | null;
    extractedText?: string | null;
    pages: Array<{ page: number; section?: string; text: string }>;
  }>;
  bids: Array<Record<string, unknown>>;
}

export interface ObjectiveExecutionResponse {
  objectiveId: string;
  executionId: string;
  status: string;
  plan: {
    schemaVersion: "1.0";
    objectiveId: string;
    maxParallel: number;
    totalBudgetUsd: number;
    tasks: Array<{
      taskKey: string;
      agentType: string;
      description: string;
      dependsOn: string[];
      acceptanceCriteria: string[];
      maxTokens: number;
      maxCostUsd: number;
    }>;
  };
  agentResults: Array<Record<string, unknown>>;
  synthesis: Record<string, unknown>;
  verificationSummary: {
    verifiedCount: number;
    rejectedCount: number;
    needsHumanReviewCount: number;
    conflicts: Array<Record<string, unknown>>;
  };
  totalUsage: {
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  };
}

/**
 * AiServiceClient encapsulates service-to-service HTTP calls from the TypeScript
 * Business API to the internal Python FastAPI AI service, attaching x-internal-token
 * and x-correlation-id on every request.
 */
export interface AiServiceClient {
  processDocument(payload: DocumentProcessingPayload): Promise<DocumentProcessingResponse>;
  executeObjective(payload: ObjectiveExecutionPayload): Promise<ObjectiveExecutionResponse>;
  resumeExecution(params: {
    correlationId: string;
    organizationId: string;
    projectId: string;
    executionId: string;
  }): Promise<ObjectiveExecutionResponse>;
}

export class HttpAiServiceClient implements AiServiceClient {
  private readonly baseUrl: string;
  private readonly serviceSecret: string;
  private readonly timeoutMs: number;

  constructor() {
    const env = getEnv();
    this.baseUrl = env.AI_SERVICE_URL.replace(/\/$/, "");
    this.serviceSecret = env.INTERNAL_SERVICE_SECRET;
    this.timeoutMs = env.AI_SERVICE_TIMEOUT_MS;
  }

  private async post<T>(path: string, correlationId: string, body: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-internal-token": this.serviceSecret,
          "x-correlation-id": correlationId,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        throw new ServiceUnavailableError(
          `AI service returned ${response.status}: ${text.slice(0, 300)}`,
        );
      }
      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof ServiceUnavailableError) {
        throw err;
      }
      throw new ServiceUnavailableError(`Failed to reach AI service: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async processDocument(payload: DocumentProcessingPayload): Promise<DocumentProcessingResponse> {
    return this.post<DocumentProcessingResponse>(
      "/internal/v1/document-processing",
      payload.correlationId,
      payload,
    );
  }

  async executeObjective(payload: ObjectiveExecutionPayload): Promise<ObjectiveExecutionResponse> {
    return this.post<ObjectiveExecutionResponse>(
      "/internal/v1/objective-executions",
      payload.correlationId,
      payload,
    );
  }

  async resumeExecution(params: {
    correlationId: string;
    organizationId: string;
    projectId: string;
    executionId: string;
  }): Promise<ObjectiveExecutionResponse> {
    return this.post<ObjectiveExecutionResponse>(
      `/internal/v1/executions/${encodeURIComponent(params.executionId)}/resume`,
      params.correlationId,
      {
        organizationId: params.organizationId,
        projectId: params.projectId,
      },
    );
  }
}

let activeAiClient: AiServiceClient | null = null;

export function getAiServiceClient(): AiServiceClient {
  if (activeAiClient) {
    return activeAiClient;
  }
  activeAiClient = new HttpAiServiceClient();
  return activeAiClient;
}

export function setAiServiceClient(client: AiServiceClient | null): void {
  activeAiClient = client;
}
