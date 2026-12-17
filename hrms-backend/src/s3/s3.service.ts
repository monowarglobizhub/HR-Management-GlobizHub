import { Injectable, InternalServerErrorException } from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { extname, join, basename } from 'path';
import * as fs from 'fs';
import { randomBytes } from 'crypto';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PrismaService } from '../prisma/prisma.service';

/**
 * v3.27.0 — unified, mode-aware file storage.
 *
 * The super admin chooses where uploaded files live:
 *   • LOCAL (default)  — "on storage": files are written under
 *     <cwd>/uploads and served by the static module at /uploads/*. Generated
 *     URLs are RELATIVE (/uploads/…), so they work behind any proxy/domain.
 *   • EXTERNAL — an S3-compatible object store (AWS S3, MinIO, R2, Spaces…)
 *     mapped by the super admin (endpoint, region, bucket, keys, optional
 *     public base URL). URLs are generated from publicBaseUrl or the
 *     endpoint/bucket.
 *
 * This replaces the old behaviour that saved fake
 * `https://<bucket>.s3.amazonaws.com/…` URLs whenever AWS credentials were
 * absent — files were never stored and every logo/profile image link was
 * permanently dead. Method signatures are unchanged, so every existing
 * caller (company logo, profile photos, documents, payroll, messaging,
 * CMS) keeps working without edits.
 */
@Injectable()
export class S3Service {
  private s3Client: S3Client;
  private bucketName: string;
  private cfgCache: {
    at: number;
    cfg: {
      mode: 'LOCAL' | 'EXTERNAL';
      endpoint?: string | null;
      region: string;
      bucket?: string | null;
      accessKeyId?: string | null;
      secretAccessKey?: string | null;
      publicBaseUrl?: string | null;
      forcePathStyle: boolean;
    };
  } | null = null;

  private externalClient: S3Client | null = null;
  private externalClientKey = '';

  constructor(private prisma: PrismaService) {
    // Legacy env-based client — used only when the super admin has not
    // configured storage yet AND env credentials exist (back-compat).
    this.s3Client = new S3Client({
      region: process.env.AWS_REGION || 'us-east-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'demo-access-key-id',
        secretAccessKey:
          process.env.AWS_SECRET_ACCESS_KEY || 'demo-secret-access-key',
      },
      endpoint: process.env.AWS_S3_ENDPOINT || undefined,
      forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === 'true',
    });
    this.bucketName = process.env.AWS_S3_BUCKET || 'hrms-uploads-bucket';
  }

  /** Physical root for on-server storage (same dir the static module serves). */
  private localRoot(): string {
    return join(process.cwd(), 'uploads');
  }

  /**
   * Active storage configuration. DB singleton (StorageSettings) wins;
   * falls back to env-based EXTERNAL when the super admin never configured
   * storage but real AWS credentials exist — otherwise LOCAL.
   */
  private async storageConfig() {
    if (this.cfgCache && Date.now() - this.cfgCache.at < 15_000) {
      return this.cfgCache.cfg;
    }
    let cfg: any = null;
    try {
      const row = await this.prisma.storageSettings.findFirst();
      if (row) {
        cfg = {
          mode: row.mode === 'EXTERNAL' && row.bucket ? 'EXTERNAL' : 'LOCAL',
          endpoint: row.endpoint,
          region: row.region || 'ap-south-1',
          bucket: row.bucket,
          accessKeyId: row.accessKeyId,
          secretAccessKey: row.secretAccessKey,
          publicBaseUrl: row.publicBaseUrl,
          forcePathStyle: row.forcePathStyle,
        };
      }
    } catch {
      // table not migrated yet — fall through to env defaults
    }
    if (!cfg) {
      const hasEnvCreds =
        !!process.env.AWS_ACCESS_KEY_ID &&
        process.env.AWS_ACCESS_KEY_ID !== 'demo-access-key-id';
      cfg = hasEnvCreds
        ? {
            mode: 'EXTERNAL' as const,
            endpoint: process.env.AWS_S3_ENDPOINT || null,
            region: process.env.AWS_REGION || 'us-east-1',
            bucket: process.env.AWS_S3_BUCKET || 'hrms-uploads-bucket',
            accessKeyId: process.env.AWS_ACCESS_KEY_ID,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
            publicBaseUrl: null,
            forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === 'true',
          }
        : { mode: 'LOCAL' as const, forcePathStyle: true, region: 'ap-south-1' };
    }
    this.cfgCache = { at: Date.now(), cfg };
    return cfg;
  }

  /** Fresh S3 client bound to the CURRENT external settings. */
  private async externalS3() {
    const cfg = await this.storageConfig();
    const key = `${cfg.endpoint}|${cfg.region}|${cfg.bucket}|${cfg.accessKeyId}|${cfg.forcePathStyle}`;
    if (!this.externalClient || this.externalClientKey !== key) {
      this.externalClient = new S3Client({
        region: cfg.region || 'us-east-1',
        credentials: {
          accessKeyId: cfg.accessKeyId || '',
          secretAccessKey: cfg.secretAccessKey || '',
        },
        endpoint: cfg.endpoint || undefined,
        forcePathStyle: cfg.forcePathStyle !== false,
      });
      this.externalClientKey = key;
    }
    return { client: this.externalClient, cfg };
  }

  /**
   * Store a file and return its public URL according to the active mode.
   * LOCAL → relative `/uploads/<folder>/<file>` (served by the static module).
   */
  async uploadFile(
    file: Express.Multer.File,
    folder: string = 'uploads',
  ): Promise<string> {
    const cfg = await this.storageConfig();
    const safeFolder = folder.replace(/[^a-zA-Z0-9-_]/g, '-');
    // v3.38.0 SECURITY — the extension came from the user-supplied filename
    // while only the (spoofable) mimetype was validated, so `shell.html`
    // sent as image/png was stored and served inline from the app origin
    // (stored XSS). The extension is now derived from an allowlist keyed on
    // the mimetype; anything unknown becomes a safe .bin.
    const SAFE_EXT_BY_MIME: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'image/gif': '.gif',
      'application/pdf': '.pdf',
      'application/msword': '.doc',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
      'application/vnd.ms-excel': '.xls',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
      'text/plain': '.txt',
      'text/csv': '.csv',
    };
    const ext = SAFE_EXT_BY_MIME[file.mimetype] || '.bin';
    const filename = `${Date.now()}-${randomBytes(8).toString('hex')}${ext}`;

    if (cfg.mode === 'EXTERNAL' && cfg.bucket) {
      const key = `${safeFolder}/${filename}`;
      const { client, cfg: c } = await this.externalS3();
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: c.bucket as string,
            Key: key,
            Body: file.buffer,
            ContentType: file.mimetype,
          }),
        );
        if (c.publicBaseUrl) {
          return `${c.publicBaseUrl.replace(/\/$/, '')}/${key}`;
        }
        if (c.endpoint) {
          const base = c.endpoint.replace(/\/$/, '');
          return c.forcePathStyle !== false
            ? `${base}/${c.bucket}/${key}`
            : `${base.replace(/^https?:\/\/([^/]+)$/, `https://$1`).replace(/^https?:\/\/([^.]+)$/, `https://${c.bucket}.$1`)}/${key}`;
        }
        return `https://${c.bucket}.s3.${c.region}.amazonaws.com/${key}`;
      } catch (error: any) {
        console.error('External storage upload failed:', error?.message);
        throw new InternalServerErrorException(
          `External storage upload failed: ${error?.message || 'unknown error'}`,
        );
      }
    }

    // LOCAL (default) — write under uploads/
    const dir = join(this.localRoot(), safeFolder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(join(dir, filename), file.buffer);
    // Relative URL — resolved against whatever origin serves the app,
    // so it keeps working behind custom domains and the dev proxy.
    return `/uploads/${safeFolder}/${filename}`;
  }

  /** Viewing URL (LOCAL files are already public via /uploads). */
  async getPresignedUrl(fileKey: string): Promise<string> {
    if (!fileKey) return '';
    const cfg = await this.storageConfig();
    if (cfg.mode === 'LOCAL') {
      // Locally stored paths are directly servable — return as-is.
      return fileKey;
    }
    if (!cfg.bucket) return fileKey;

    let key = fileKey;
    if (fileKey.startsWith('http')) {
      try {
        const url = new URL(fileKey);
        const pathname = url.pathname;
        const bucketPrefix = `/${cfg.bucket}/`;
        key = pathname.startsWith(bucketPrefix)
          ? pathname.substring(bucketPrefix.length)
          : pathname.startsWith('/')
          ? pathname.substring(1)
          : pathname;
      } catch {
        // keep the original key
      }
    }

    try {
      const { client, cfg: c } = await this.externalS3();
      return await getSignedUrl(
        client,
        new GetObjectCommand({ Bucket: c.bucket as string, Key: key }),
        { expiresIn: 900 },
      );
    } catch (error) {
      console.error('Presign failed, returning original link:', error);
      return fileKey;
    }
  }

  /** Delete by URL or key. LOCAL deletes the file when it exists. */
  async deleteFile(fileKey: string): Promise<void> {
    if (!fileKey) return;
    const cfg = await this.storageConfig();

    if (cfg.mode === 'LOCAL') {
      try {
        // Only delete inside our uploads root (never touch other paths)
        if (fileKey.startsWith('/uploads/')) {
          const rel = fileKey.replace('/uploads/', '');
          const target = join(this.localRoot(), rel);
          if (
            target.startsWith(this.localRoot()) &&
            basename(target) !== '' &&
            fs.existsSync(target)
          ) {
            fs.unlinkSync(target);
          }
        }
      } catch (error) {
        console.error('Local file delete failed:', error);
      }
      return;
    }
    if (!cfg.bucket) return;

    let key = fileKey;
    if (fileKey.startsWith('http')) {
      try {
        const url = new URL(fileKey);
        const pathname = url.pathname;
        const bucketPrefix = `/${cfg.bucket}/`;
        key = pathname.startsWith(bucketPrefix)
          ? pathname.substring(bucketPrefix.length)
          : pathname.startsWith('/')
          ? pathname.substring(1)
          : pathname;
      } catch {
        // keep the original key
      }
    }

    try {
      const { client, cfg: c } = await this.externalS3();
      await client.send(
        new DeleteObjectCommand({ Bucket: c.bucket as string, Key: key }),
      );
    } catch (error) {
      console.error('External delete failed:', error);
    }
  }
}
