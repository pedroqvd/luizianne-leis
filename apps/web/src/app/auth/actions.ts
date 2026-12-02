'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { logSecurityAudit } from '@/lib/auth-guard';
import {
  checkRateLimit,
  getRequestClientContext,
  resetRateLimit,
} from '@/lib/rate-limit';

function buildLoginBucketKey(email: string, ipHash: string): string {
  const normEmail = String(email ?? '').trim().toLowerCase().slice(0, 120);
  return `auth-login:${ipHash}:${normEmail || 'anon'}`;
}

export async function checkPreLoginRateLimit(email: string): Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
}> {
  const { ipHash } = getRequestClientContext();
  const rl = await checkRateLimit({
    key: buildLoginBucketKey(email, ipHash),
    maxAttempts: 8,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  if (!rl.allowed) {
    await logSecurityAudit({
      actorId: null,
      actorEmail: String(email ?? '').trim().toLowerCase().slice(0, 120) || null,
      action: 'AUTH_LOGIN_LOCKOUT',
      resourceType: 'auth',
      severity: 'critical',
      metadata: { retryAfterSeconds: rl.retryAfterSeconds },
    });
  }

  return { allowed: rl.allowed, retryAfterSeconds: rl.retryAfterSeconds };
}

export async function recordFailedLoginAction(email: string): Promise<void> {
  const cleanEmail = String(email ?? '').trim().toLowerCase().slice(0, 120) || null;
  await logSecurityAudit({
    actorId: null,
    actorEmail: cleanEmail,
    action: 'AUTH_LOGIN_FAILED',
    resourceType: 'auth',
    severity: 'warning',
  });
}

export async function resetLoginRateLimitAction(email: string): Promise<void> {
  const { ipHash } = getRequestClientContext();
  await resetRateLimit(buildLoginBucketKey(email, ipHash));
}

export async function logMfaAuditAction(
  action: 'MFA_ENROLL' | 'MFA_UNENROLL' | 'MFA_VERIFY_SUCCESS',
): Promise<void> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    await logSecurityAudit({
      actorId: user.id,
      actorEmail: user.email ?? null,
      action,
      resourceType: 'auth_mfa',
      resourceId: user.id,
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Inicializa o registro do usuário autenticado em `app_users` de forma segura:
 * - Identidade (`id` e `email`) obtida exclusivamente da sessão autenticada no servidor.
 * - Nunca sobrescreve `role` de um usuário já existente (impede escalada ou rebaixamento acidental).
 */
export async function setupUser(opts?: {
  id?: string;
  email?: string;
  name?: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    throw new Error('Sessão inválida ou usuário não autenticado');
  }

  const userId = user.id;
  const userEmail = user.email;
  const candidateName =
    opts?.name?.trim() ||
    user.user_metadata?.full_name?.trim() ||
    userEmail.split('@')[0];

  const admin = createAdminClient();

  const { data: existing } = await admin
    .from('app_users')
    .select('id, role, name')
    .eq('id', userId)
    .maybeSingle();

  if (!existing) {
    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const { count } = await admin
      .from('app_users')
      .select('*', { count: 'exact', head: true });

    const role =
      count === 0 || (adminEmail && userEmail.toLowerCase() === adminEmail)
        ? 'admin'
        : 'member';

    await admin.from('app_users').insert({
      id: userId,
      email: userEmail,
      name: candidateName,
      role,
    });

    await logSecurityAudit({
      actorId: userId,
      actorEmail: userEmail,
      action: 'AUTH_SETUP_NEW_USER',
      resourceType: 'app_users',
      resourceId: userId,
      metadata: { role },
    });
  } else if (!existing.name && candidateName) {
    await admin
      .from('app_users')
      .update({ name: candidateName })
      .eq('id', userId);
  }

  const { data: areas } = await admin.from('notification_areas').select('id');
  if (areas?.length) {
    await admin.from('user_subscriptions').upsert(
      areas.map((a) => ({ user_id: userId, area_id: a.id, enabled: false })),
      { onConflict: 'user_id,area_id', ignoreDuplicates: true },
    );
  }
}
