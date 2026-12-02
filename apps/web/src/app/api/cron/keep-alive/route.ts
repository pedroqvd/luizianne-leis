import { NextRequest, NextResponse } from 'next/server';
import * as crypto from 'node:crypto';
import { buildEndpointUrl } from '@/lib/api-url';
import { checkRateLimit, hashIpForAudit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function matchesTimingSafe(candidate?: string | null, expected?: string | null): boolean {
  if (!candidate || !expected) return false;
  const a = Buffer.from(candidate.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const adminToken = process.env.ADMIN_TOKEN?.trim();

  if (cronSecret || adminToken) {
    const authHeader = request.headers.get('authorization') ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerCron = request.headers.get('x-cron-secret') ?? '';
    const headerAdmin = request.headers.get('x-admin-token') ?? '';

    const authorized = [bearer, headerCron, headerAdmin].some(
      (c) =>
        (cronSecret && matchesTimingSafe(c, cronSecret)) ||
        (adminToken && matchesTimingSafe(c, adminToken)),
    );

    if (!authorized) {
      return NextResponse.json({ ok: false, error: 'Unauthorized cron request' }, { status: 401 });
    }
  } else {
    // Preserva o cron diário da Vercel (vercel.json) caso CRON_SECRET ainda não esteja cadastrado, limitando abuso externo
    const rawIp =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      'unknown';
    const rl = await checkRateLimit({
      key: `cron-keepalive:${hashIpForAudit(rawIp)}`,
      maxAttempts: 6,
      windowSeconds: 3600,
      blockSeconds: 3600,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } },
      );
    }
  }

  const targetUrl = buildEndpointUrl('/admin/auto-sync');
  const forwardSecret = adminToken || cronSecret || '';

  try {
    const headers: Record<string, string> = {};
    if (forwardSecret) {
      headers['x-admin-token'] = forwardSecret;
    }

    const res = await fetch(targetUrl, {
      cache: 'no-store',
      headers,
      signal: AbortSignal.timeout(9_000),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      backend: data,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        wakingUp: true,
        message: 'Waking up backend instance',
      },
      { status: 202 },
    );
  }
}
