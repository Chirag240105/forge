import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv } from "../../config/env.js";

export interface StorageProvider {
  createPresignedUploadUrl(params: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }): Promise<{ url: string; bucket: string; key: string; expiresInSeconds: number }>;

  createPresignedDownloadUrl(params: {
    key: string;
    expiresInSeconds?: number;
  }): Promise<{ url: string; bucket: string; key: string; expiresInSeconds: number }>;

  putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  getObjectBuffer(key: string): Promise<Buffer>;
  headObject(key: string): Promise<{ contentLength: number; contentType?: string } | null>;
}

export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    const env = getEnv();
    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }

  async createPresignedUploadUrl(params: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }) {
    const expiresInSeconds = params.expiresInSeconds ?? 300;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.contentType,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return { url, bucket: this.bucket, key: params.key, expiresInSeconds };
  }

  async createPresignedDownloadUrl(params: { key: string; expiresInSeconds?: number }) {
    const expiresInSeconds = params.expiresInSeconds ?? 120;
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return { url, bucket: this.bucket, key: params.key, expiresInSeconds };
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
    if (!res.Body) {
      throw new Error(`Empty object body for key ${key}`);
    }
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async headObject(key: string): Promise<{ contentLength: number; contentType?: string } | null> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      return {
        contentLength: res.ContentLength ?? 0,
        contentType: res.ContentType,
      };
    } catch {
      return null;
    }
  }
}

/**
 * In-memory storage adapter for automated tests so cloud/SeaweedFS is not mandatory.
 */
export class InMemoryStorageProvider implements StorageProvider {
  private readonly store = new Map<string, { body: Buffer; contentType: string }>();
  private readonly bucket = "forge-mock-bucket";

  async createPresignedUploadUrl(params: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }) {
    const expiresInSeconds = params.expiresInSeconds ?? 300;
    return {
      url: `https://mock-s3.local/${this.bucket}/${encodeURIComponent(params.key)}?upload=1`,
      bucket: this.bucket,
      key: params.key,
      expiresInSeconds,
    };
  }

  async createPresignedDownloadUrl(params: { key: string; expiresInSeconds?: number }) {
    const expiresInSeconds = params.expiresInSeconds ?? 120;
    return {
      url: `https://mock-s3.local/${this.bucket}/${encodeURIComponent(params.key)}?download=1`,
      bucket: this.bucket,
      key: params.key,
      expiresInSeconds,
    };
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    this.store.set(params.key, { body: Buffer.from(params.body), contentType: params.contentType });
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const item = this.store.get(key);
    if (!item) {
      throw new Error(`Mock S3 object not found: ${key}`);
    }
    return item.body;
  }

  async headObject(key: string): Promise<{ contentLength: number; contentType?: string } | null> {
    const item = this.store.get(key);
    if (!item) {
      return null;
    }
    return { contentLength: item.body.length, contentType: item.contentType };
  }
}

let activeStorageProvider: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (activeStorageProvider) {
    return activeStorageProvider;
  }
  const env = getEnv();
  activeStorageProvider =
    env.STORAGE_MODE === "mock" ? new InMemoryStorageProvider() : new S3StorageProvider();
  return activeStorageProvider;
}

export function setStorageProvider(provider: StorageProvider | null): void {
  activeStorageProvider = provider;
}
