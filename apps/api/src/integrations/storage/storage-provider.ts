import {
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv } from "../../config/env.js";

/**
 * StorageProvider abstracts private AWS S3 and the in-memory test adapter.
 */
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
  deleteObject(key: string): Promise<void>;
}

export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    const env = getEnv();
    this.bucket = env.AWS_S3_BUCKET;
    this.client = new S3Client({
      region: env.AWS_REGION,
    });
  }

  async createPresignedUploadUrl(params: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }) {
    const expiresInSeconds = params.expiresInSeconds ?? getEnv().AWS_S3_UPLOAD_URL_EXPIRY_SECONDS;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.contentType,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return { url, bucket: this.bucket, key: params.key, expiresInSeconds };
  }

  async createPresignedDownloadUrl(params: { key: string; expiresInSeconds?: number }) {
    const expiresInSeconds = params.expiresInSeconds ?? getEnv().AWS_S3_DOWNLOAD_URL_EXPIRY_SECONDS;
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
    } catch (error) {
      if (error && typeof error === "object" && "$metadata" in error) {
        const metadata = error.$metadata as { httpStatusCode?: number };
        if (metadata.httpStatusCode === 404) return null;
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/**
 * In-memory storage adapter for automated tests without AWS credentials.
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

  async deleteObject(key: string): Promise<void> {
    this.store.delete(key);
  }
}

let activeStorageProvider: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (activeStorageProvider) {
    return activeStorageProvider;
  }
  const env = getEnv();
  activeStorageProvider = env.NODE_ENV === "test" ? new InMemoryStorageProvider() : new S3StorageProvider();
  return activeStorageProvider;
}

export function setStorageProvider(provider: StorageProvider | null): void {
  activeStorageProvider = provider;
}
