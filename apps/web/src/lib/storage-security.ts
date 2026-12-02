import * as crypto from 'node:crypto';
import type { TabSlug } from '@/lib/navigation';
import { createAdminClient } from '@/lib/supabase/admin';

export const MAX_PROTECTED_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const PROTECTED_BUCKET_TABS: Record<string, TabSlug> = {
  'demand-attachments': 'demandas',
  'presence-photos': 'presenca',
  'emenda-evidences': 'emendas',
};

export type ProtectedBucketName = keyof typeof PROTECTED_BUCKET_TABS;

const SAFE_OBJECT_PATH_RE = /^[a-zA-Z0-9._/-]{3,200}$/;

export function isSafeObjectPath(objectPath: string): boolean {
  if (!objectPath || !SAFE_OBJECT_PATH_RE.test(objectPath)) return false;
  if (
    objectPath.includes('..') ||
    objectPath.startsWith('/') ||
    objectPath.endsWith('/') ||
    objectPath.includes('//')
  ) {
    return false;
  }
  return true;
}

/**
 * Inspeciona os magic bytes (assinatura binária real) do arquivo,
 * bloqueando executáveis, HTML/SVG com scripts ou arquivos falsificados.
 */
export function detectValidatedFileSignature(
  bytes: Buffer,
  declaredMime?: string,
): { ext: string; contentType: string } {
  if (!bytes || bytes.length < 12) {
    throw new Error('Arquivo vazio ou inválido.');
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }

  // PDF: "%PDF-"
  if (bytes.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { ext: 'pdf', contentType: 'application/pdf' };
  }

  throw new Error(
    `Formato inválido (${declaredMime || 'desconhecido'}). Envie apenas JPG, PNG, WEBP ou PDF válido.`,
  );
}

export async function uploadProtectedFile(
  bucket: ProtectedBucketName,
  file: File,
): Promise<string> {
  if (!file || file.size === 0) {
    throw new Error('Selecione um arquivo válido.');
  }
  if (file.size > MAX_PROTECTED_FILE_BYTES) {
    throw new Error('O arquivo deve ter no máximo 10 MB.');
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const { ext, contentType } = detectValidatedFileSignature(bytes, file.type);

  const admin = createAdminClient();
  const { error: createErr } = await admin.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: MAX_PROTECTED_FILE_BYTES,
  });

  if (createErr) {
    // Se o bucket já existia como público, converte-o para privado de forma transparente
    await admin.storage
      .updateBucket(bucket, {
        public: false,
        fileSizeLimit: MAX_PROTECTED_FILE_BYTES,
      })
      .catch(() => undefined);
  }

  const objectPath = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${ext}`;

  const { error: uploadError } = await admin.storage
    .from(bucket)
    .upload(objectPath, bytes, { upsert: false, contentType });

  if (uploadError) {
    throw new Error(`Erro ao enviar arquivo: ${uploadError.message}`);
  }

  return `/api/files/${bucket}/${objectPath}`;
}

/**
 * Converte URLs antigas de buckets públicos do Supabase para o gateway autenticado /api/files/...
 * e valida URLs já no formato protegido.
 */
export function normalizeProtectedAttachmentUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/api/files/')) {
    const rest = trimmed.slice('/api/files/'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return null;
    const bucket = rest.slice(0, slashIdx);
    const objPath = rest.slice(slashIdx + 1);
    if (bucket in PROTECTED_BUCKET_TABS && isSafeObjectPath(objPath)) {
      return `/api/files/${bucket}/${objPath}`;
    }
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co')) {
      const m = parsed.pathname.match(
        /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/,
      );
      if (m) {
        const bucket = decodeURIComponent(m[1]);
        const objPath = decodeURIComponent(m[2]);
        if (bucket in PROTECTED_BUCKET_TABS && isSafeObjectPath(objPath)) {
          return `/api/files/${bucket}/${objPath}`;
        }
      }
      return trimmed;
    }
  } catch {
    return null;
  }

  return null;
}

export function normalizeProtectedAttachmentList(
  urls?: (string | null | undefined)[] | null,
  maxItems = 8,
): string[] {
  if (!Array.isArray(urls)) return [];
  return urls
    .map((u) => normalizeProtectedAttachmentUrl(u))
    .filter((u): u is string => Boolean(u))
    .slice(0, maxItems);
}
