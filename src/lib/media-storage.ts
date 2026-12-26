/**
 * Tenant media & document storage adapter.
 *
 * Uses Vercel Blob (`@vercel/blob`) when `BLOB_READ_WRITE_TOKEN` is configured,
 * separating public media (`access: 'public'`) from private business documents
 * (`access: 'private'`). Falls back to local filesystem storage under
 * `storage/venue-media/<tenantId>/<uuid>.<ext>` when running locally without Blob.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { get as blobGet, put as blobPut } from '@vercel/blob';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

const MIME_TO_EXT: Record<AllowedImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'venue-media');

/**
 * Validates raw file bytes against magic signatures ONLY (never trusts client Content-Type
 * or file extensions). Explicitly rejects SVG, HTML, scripts, PDFs, and oversized files.
 */
export function detectAllowedImageMime(buf: Buffer): AllowedImageMime | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Strips JPEG APP1 (EXIF/XMP/GPS) and COM segments so sensitive camera metadata is not served.
 */
export function stripJpegMetadata(input: Buffer): Buffer {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) return input;
  const chunks: Buffer[] = [input.subarray(0, 2)];
  let offset = 2;

  while (offset + 2 <= input.length) {
    if (input[offset] !== 0xff) break;
    const marker = input[offset + 1]!;
    // SOS (Start of Scan) or EOI: copy the remainder verbatim
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(input.subarray(offset));
      return Buffer.concat(chunks);
    }
    if (offset + 4 > input.length) break;
    const segLen = input.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > input.length) break;
    // Drop APP1 (0xE1 EXIF/XMP), APP13 (0xED IPTC), and COM (0xFE)
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) {
      chunks.push(input.subarray(offset, offset + 2 + segLen));
    }
    offset += 2 + segLen;
  }

  return input;
}

export function validateUploadedImage(raw: Buffer, declaredMime?: string | null): {
  ok: true;
  mimeType: AllowedImageMime;
  ext: string;
  sanitizedBytes: Buffer;
  sha256Hex: string;
} | {
  ok: false;
  error: string;
} {
  if (raw.length === 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (raw.length > MAX_MEDIA_BYTES) {
    return { ok: false, error: 'Image must be 5 MB or smaller.' };
  }

  const head = raw.subarray(0, 256).toString('utf8').toLowerCase();
  if (
    head.includes('<svg') ||
    head.includes('<!doctype html') ||
    head.includes('<html') ||
    head.includes('<script') ||
    (declaredMime && declaredMime.toLowerCase().includes('svg'))
  ) {
    return { ok: false, error: 'SVG and executable markup uploads are not permitted.' };
  }

  const detected = detectAllowedImageMime(raw);
  if (!detected) {
    return { ok: false, error: 'Only valid JPEG, PNG, or WebP images are permitted.' };
  }

  const sanitizedBytes = detected === 'image/jpeg' ? stripJpegMetadata(raw) : raw;
  const sha256Hex = crypto.createHash('sha256').update(sanitizedBytes).digest('hex');

  return {
    ok: true,
    mimeType: detected,
    ext: MIME_TO_EXT[detected],
    sanitizedBytes,
    sha256Hex,
  };
}

function assertSafeStorageKey(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, '/');
  if (normalized.includes('..') || path.isAbsolute(normalized)) {
    throw new Error('Invalid media storage key.');
  }
  const resolved = path.resolve(STORAGE_ROOT, normalized);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Media path escapes storage root.');
  }
  return resolved;
}

export interface StorageOptions {
  access?: 'public' | 'private';
  contentType?: string;
}

export function isBlobStorageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function getBlobStoreAccess(): 'public' | 'private' {
  return process.env.BLOB_STORE_ACCESS === 'public' ? 'public' : 'private';
}

function isBlobUrl(storageKey: string): boolean {
  return storageKey.startsWith('https://') && storageKey.includes('.blob.vercel-storage.com');
}

function inferBlobAccessFromUrl(storageKey: string): 'public' | 'private' {
  if (storageKey.includes('.private.blob.vercel-storage.com')) return 'private';
  if (storageKey.includes('.public.blob.vercel-storage.com')) return 'public';
  return getBlobStoreAccess();
}

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  return Buffer.concat(chunks, total);
}

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

export async function saveTenantMediaFile(
  tenantId: string,
  ext: string,
  bytes: Buffer,
  options?: StorageOptions,
): Promise<string> {
  const safeTenant = tenantId.replace(/[^a-f0-9-]/gi, '');
  if (!safeTenant) throw new Error('Invalid tenant identifier for storage.');
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase();
  const filename = `${crypto.randomUUID()}.${safeExt}`;
  const requestedAccess = options?.access ?? 'public';
  const relativeKey = `${safeTenant}/${filename}`;

  if (isBlobStorageConfigured()) {
    const storeAccess = getBlobStoreAccess();
    if (requestedAccess === 'private' && storeAccess === 'public') {
      throw new Error('Cannot store private document in a public Blob store.');
    }
    const prefix = requestedAccess === 'private' ? 'private-docs' : 'venue-media';
    const contentType = options?.contentType ?? EXT_TO_CONTENT_TYPE[safeExt] ?? 'application/octet-stream';
    const result = await blobPut(`${prefix}/${relativeKey}`, bytes, {
      access: storeAccess,
      contentType,
      addRandomSuffix: false,
    });
    return result.url;
  }

  if (process.env.VERCEL === '1' || process.env.NODE_ENV === 'production') {
    throw new Error(
      'Cloud object storage (BLOB_READ_WRITE_TOKEN) is required in cloud deployments; local filesystem fallback is disabled.',
    );
  }

  const storageKey = requestedAccess === 'private' ? `private/${relativeKey}` : relativeKey;
  const fullPath = assertSafeStorageKey(storageKey);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, bytes);
  return storageKey;
}

export async function readTenantMediaFile(
  storageKey: string,
  _options?: StorageOptions,
): Promise<Buffer | null> {
  try {
    if (isBlobUrl(storageKey)) {
      const access = inferBlobAccessFromUrl(storageKey);
      const result = await blobGet(storageKey, { access });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      return await streamToBuffer(result.stream);
    }
    const fullPath = assertSafeStorageKey(storageKey);
    return await fs.readFile(fullPath);
  } catch {
    return null;
  }
}

export function sanitizeDisplayFilename(name: string): string {
  return path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'image';
}
