import * as crypto from 'node:crypto';
import { headers } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';

interface MemoryBucket {
  attempts: number;
  windowStartMs: number;
  blockedUntilMs: number | null;
}

const memoryFallback = new Map<string, MemoryBucket>();
const MAX_MEMORY_BUCKETS = 2000;

export function hashIpForAudit(rawIp?: string | null): string {
  const clean = (rawIp ?? 'unknown').trim() || 'unknown';
  const salt = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'luizianne-ip-salt').slice(0, 16);
  return crypto
    .createHash('sha256')
    .update(`${salt}:${clean}`)
    .digest('hex')
    .slice(0, 20);
}

export function getRequestClientContext(): { ipHash: string; userAgent: string | null } {
  try {
    const h = headers();
    const xff = h.get('x-forwarded-for');
    const firstIp = xff ? xff.split(',')[0]?.trim() : h.get('x-real-ip')?.trim();
    const ua = h.get('user-agent')?.trim().slice(0, 240) || null;
    return {
      ipHash: hashIpForAudit(firstIp),
      userAgent: ua,
    };
  } catch {
    return {
      ipHash: hashIpForAudit('server-internal'),
      userAgent: null,
    };
  }
}

function checkMemoryRateLimit(
  key: string,
  maxAttempts: number,
  windowSeconds: number,
  blockSeconds: number,
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  if (memoryFallback.size >= MAX_MEMORY_BUCKETS) {
    const oldest = memoryFallback.keys().next().value;
    if (oldest) memoryFallback.delete(oldest);
  }

  const existing = memoryFallback.get(key);
  if (existing) {
    if (existing.blockedUntilMs && existing.blockedUntilMs > now) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(Math.ceil((existing.blockedUntilMs - now) / 1000), 1),
      };
    }

    if (existing.windowStartMs + windowSeconds * 1000 <= now) {
      memoryFallback.set(key, { attempts: 1, windowStartMs: now, blockedUntilMs: null });
      return { allowed: true, remaining: Math.max(maxAttempts - 1, 0), retryAfterSeconds: 0 };
    }

    const nextAttempts = existing.attempts + 1;
    if (nextAttempts > maxAttempts) {
      const blockedUntilMs = now + blockSeconds * 1000;
      memoryFallback.set(key, {
        attempts: nextAttempts,
        windowStartMs: existing.windowStartMs,
        blockedUntilMs,
      });
      return { allowed: false, remaining: 0, retryAfterSeconds: blockSeconds };
    }

    memoryFallback.set(key, {
      attempts: nextAttempts,
      windowStartMs: existing.windowStartMs,
      blockedUntilMs: null,
    });
    return { allowed: true, remaining: Math.max(maxAttempts - nextAttempts, 0), retryAfterSeconds: 0 };
  }

  memoryFallback.set(key, { attempts: 1, windowStartMs: now, blockedUntilMs: null });
  return { allowed: true, remaining: Math.max(maxAttempts - 1, 0), retryAfterSeconds: 0 };
}

export async function checkRateLimit(params: {
  key: string;
  maxAttempts: number;
  windowSeconds: number;
  blockSeconds: number;
}): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc('check_security_rate_limit', {
      p_bucket_key: params.key,
      p_max_attempts: params.maxAttempts,
      p_window_seconds: params.windowSeconds,
      p_block_seconds: params.blockSeconds,
    });

    if (!error && Array.isArray(data) && data.length > 0) {
      const row = data[0];
      return {
        allowed: Boolean(row.allowed),
        remaining: Number(row.remaining ?? 0),
        retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
      };
    }
  } catch {
    // Fallback em memória caso a migration 030 ainda não tenha rodado em ambiente local
  }

  return checkMemoryRateLimit(
    params.key,
    params.maxAttempts,
    params.windowSeconds,
    params.blockSeconds,
  );
}

export async function resetRateLimit(key: string): Promise<void> {
  memoryFallback.delete(key);
  try {
    const admin = createAdminClient();
    await admin.rpc('reset_security_rate_limit', { p_bucket_key: key });
  } catch {
    // Ignora se tabela/função não disponível
  }
}
