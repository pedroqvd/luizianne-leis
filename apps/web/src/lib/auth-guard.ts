import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ALL_TAB_SLUGS, isTabAllowed, type TabSlug } from '@/lib/navigation';
import { getRequestClientContext } from '@/lib/rate-limit';

export interface UserAccessContext {
  userId: string | null;
  email: string | null;
  isAdmin: boolean;
  allowedTabs: string[] | null;
}

export async function getUserAccessContext(): Promise<UserAccessContext> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return { userId: null, email: null, isAdmin: false, allowedTabs: null };
    }

    const admin = createAdminClient();
    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const userEmailLower = user.email?.trim().toLowerCase() ?? '';

    let { data: profile } = await admin
      .from('app_users')
      .select('id, role, name')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile && user.email) {
      const { count } = await admin
        .from('app_users')
        .select('*', { count: 'exact', head: true });

      const role =
        count === 0 || (adminEmail && userEmailLower === adminEmail)
          ? 'admin'
          : 'member';

      const candidateName =
        user.user_metadata?.full_name?.trim() || user.email.split('@')[0];

      const { data: inserted } = await admin
        .from('app_users')
        .upsert(
          {
            id: user.id,
            email: user.email,
            name: candidateName,
            role,
          },
          { onConflict: 'id' },
        )
        .select('id, role, name')
        .single();

      profile = inserted ?? { id: user.id, role, name: candidateName };

      const { data: areas } = await admin.from('notification_areas').select('id');
      if (areas?.length) {
        await admin.from('user_subscriptions').upsert(
          areas.map((a) => ({ user_id: user.id, area_id: a.id, enabled: false })),
          { onConflict: 'user_id,area_id', ignoreDuplicates: true },
        );
      }
    } else if (
      profile &&
      adminEmail &&
      userEmailLower === adminEmail &&
      profile.role !== 'admin'
    ) {
      await admin
        .from('app_users')
        .update({ role: 'admin' })
        .eq('id', user.id);
      profile = { ...profile, role: 'admin' };
    }

    const isAdmin = profile?.role === 'admin';
    if (isAdmin) {
      return {
        userId: user.id,
        email: user.email ?? null,
        isAdmin: true,
        allowedTabs: null,
      };
    }

    const { data: perms } = await admin
      .from('user_tab_permissions')
      .select('tab_slug, enabled')
      .eq('user_id', user.id);

    if (!perms?.length) {
      return {
        userId: user.id,
        email: user.email ?? null,
        isAdmin: false,
        allowedTabs: [...ALL_TAB_SLUGS],
      };
    }

    const map = Object.fromEntries(perms.map((p) => [p.tab_slug, p.enabled]));
    const allowedTabs = ALL_TAB_SLUGS.filter((s) => map[s] !== false);
    return {
      userId: user.id,
      email: user.email ?? null,
      isAdmin: false,
      allowedTabs,
    };
  } catch {
    return { userId: null, email: null, isAdmin: false, allowedTabs: null };
  }
}

export async function requireTabAccess(
  slug: TabSlug,
  options?: { isAction?: boolean },
): Promise<{ userId: string; email: string | null; isAdmin: boolean }> {
  const ctx = await getUserAccessContext();
  if (!ctx.userId) {
    if (options?.isAction) throw new Error('Não autenticado');
    redirect('/login');
  }

  const hasAccess = ctx.isAdmin || isTabAllowed(slug, ctx.allowedTabs);

  if (!hasAccess) {
    if (options?.isAction) {
      throw new Error('Sem permissão para acessar ou modificar dados desta aba');
    }
    redirect('/');
  }

  return { userId: ctx.userId, email: ctx.email, isAdmin: ctx.isAdmin };
}

export async function requireAdminAccess(options?: { isAction?: boolean }) {
  const ctx = await getUserAccessContext();
  if (!ctx.userId) {
    if (options?.isAction) throw new Error('Não autenticado');
    redirect('/login');
  }
  if (!ctx.isAdmin) {
    if (options?.isAction) throw new Error('Acesso restrito a administradores');
    redirect('/');
  }
  return { userId: ctx.userId, email: ctx.email, admin: createAdminClient() };
}

export type AuditSeverity = 'info' | 'warning' | 'critical';

function inferAuditSeverity(action: string, explicit?: AuditSeverity): AuditSeverity {
  if (explicit) return explicit;
  const upper = action.toUpperCase();
  if (
    upper.includes('LOCKOUT') ||
    upper.includes('BRUTEFORCE') ||
    upper.includes('MEMBER_REMOVE') ||
    upper.includes('ROLE_UPDATE') ||
    upper.includes('BACKUP_EXPORT') ||
    upper.includes('MFA_UNENROLL')
  ) {
    return 'critical';
  }
  if (
    upper.includes('DELETE') ||
    upper.includes('PIN_INVALID') ||
    upper.includes('PIN_UPDATE') ||
    upper.includes('PERMISSION') ||
    upper.includes('INVITE') ||
    upper.includes('MFA_') ||
    upper.includes('AUDIT_EXPORT')
  ) {
    return 'warning';
  }
  return 'info';
}

export async function logSecurityAudit(params: {
  actorId: string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | number | null;
  severity?: AuditSeverity;
  metadata?: Record<string, any>;
}) {
  const severity = inferAuditSeverity(params.action, params.severity);
  const { ipHash, userAgent } = getRequestClientContext();

  try {
    const admin = createAdminClient();
    const baseRow = {
      actor_id: params.actorId,
      actor_email: params.actorEmail ?? null,
      action: params.action,
      resource_type: params.resourceType,
      resource_id: params.resourceId != null ? String(params.resourceId) : null,
      metadata: params.metadata ?? {},
    };

    const { error } = await admin.from('security_audit_logs').insert({
      ...baseRow,
      severity,
      ip_hash: ipHash,
      user_agent: userAgent,
    });

    if (error) {
      // Fallback caso a migration 030 ainda esteja em andamento durante o deploy paralelo
      await admin.from('security_audit_logs').insert(baseRow);
    }

    if (severity === 'critical' && process.env.SECURITY_ALERT_WEBHOOK_URL?.trim()) {
      fetch(process.env.SECURITY_ALERT_WEBHOOK_URL.trim(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source: 'luizianne-plataforma-interna',
          severity,
          action: params.action,
          actorEmail: params.actorEmail ?? 'anônimo',
          resourceType: params.resourceType,
          resourceId: params.resourceId ?? null,
          ipHash,
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(4_000),
      }).catch(() => undefined);
    }
  } catch {
    // Non-fatal if audit table is not yet migrated in dev
  }
}
