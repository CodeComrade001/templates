import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { InfrastructureError } from '../../core/errors.js';
import type { HealthStatus } from '../../core/types.js';
import type { Storage } from './storage.js';

export interface S3Options {
  bucket: string;
  region?: string;
  /** Set for S3-compatible services (MinIO, Cloudflare R2, ...). */
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

/** External storage example: AWS S3 or any S3-compatible API. Not covered by automated tests (needs a bucket). */
export class S3Storage implements Storage {
  readonly name = 's3-storage';
  private client?: S3Client;
  constructor(private readonly options: S3Options) {}

  async connect(): Promise<void> {
    const { accessKeyId, secretAccessKey } = this.options;
    const client = new S3Client({
      region: this.options.region ?? 'us-east-1',
      endpoint: this.options.endpoint,
      forcePathStyle: !!this.options.endpoint,
      credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
    });
    try {
      await client.send(new HeadBucketCommand({ Bucket: this.options.bucket }));
    } catch (cause) {
      client.destroy();
      throw new InfrastructureError(`S3 bucket "${this.options.bucket}" is not reachable`, {
        cause,
      });
    }
    this.client = client;
  }
  async close(): Promise<void> {
    this.client?.destroy();
    this.client = undefined;
  }
  async health(): Promise<HealthStatus> {
    try {
      await this.s3().send(new HeadBucketCommand({ Bucket: this.options.bucket }));
      return { ok: true };
    } catch (e) {
      return { ok: false, details: e instanceof Error ? e.message : String(e) };
    }
  }
  private s3(): S3Client {
    if (!this.client) throw new InfrastructureError('S3Storage is not connected');
    return this.client;
  }
  async put(key: string, data: Uint8Array, contentType?: string): Promise<void> {
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.options.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
      }),
    );
  }
  async get(key: string): Promise<Buffer | null> {
    try {
      const res = await this.s3().send(
        new GetObjectCommand({ Bucket: this.options.bucket, Key: key }),
      );
      return res.Body ? Buffer.from(await res.Body.transformToByteArray()) : null;
    } catch (e) {
      if ((e as { name?: string }).name === 'NoSuchKey') return null;
      throw e;
    }
  }
  async delete(key: string): Promise<boolean> {
    const existed = await this.exists(key);
    await this.s3().send(new DeleteObjectCommand({ Bucket: this.options.bucket, Key: key }));
    return existed;
  }
  async exists(key: string): Promise<boolean> {
    try {
      await this.s3().send(new HeadObjectCommand({ Bucket: this.options.bucket, Key: key }));
      return true;
    } catch (e) {
      if ((e as { name?: string }).name === 'NotFound') return false;
      throw e;
    }
  }
}
