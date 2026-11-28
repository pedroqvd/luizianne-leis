'use server';

import { revalidatePath } from 'next/cache';
import { api } from '@/lib/api';
import { getUserAccessContext, requireAdminAccess, logSecurityAudit } from '@/lib/auth-guard';
import { createAdminClient } from '@/lib/supabase/admin';

export type SyncConnectorTarget = 'all' | 'senado' | 'camara' | 'editais' | 'emendas';

const CONNECTOR_ENDPOINTS: Record<SyncConnectorTarget, { method: 'GET' | 'POST'; path: string }> = {
  all:     { method: 'GET',  path: '/admin/auto-sync?force=true' },
  senado:  { method: 'POST', path: '/admin/ingest-senado' },
  camara:  { method: 'POST', path: '/admin/ingest' },
  editais: { method: 'POST', path: '/admin/ingest-editais' },
  emendas: { method: 'POST', path: '/admin/ingest-emendas-orc' },
};

export async function triggerConnectorSyncAction(target: SyncConnectorTarget) {
  const { userId, email } = await requireAdminAccess({ isAction: true });
  const cfg = CONNECTOR_ENDPOINTS[target];
  if (!cfg) throw new Error('Conector inválido.');

  const result = await api<any>(cfg.path, { method: cfg.method });

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'SETTINGS_MANUAL_SYNC',
    resourceType: 'connector',
    resourceId: target,
  });

  revalidatePath('/configuracoes');
  revalidatePath('/');
  return { ok: true, target, result };
}

export async function updateMyProfileAction(name: string) {
  const ctx = await getUserAccessContext();
  if (!ctx.userId) throw new Error('Sessão expirada.');

  const cleanName = String(name ?? '').trim().slice(0, 120);
  if (!cleanName) throw new Error('Informe seu nome.');

  const admin = createAdminClient();
  await admin.from('app_users').update({ name: cleanName }).eq('id', ctx.userId);

  await logSecurityAudit({
    actorId: ctx.userId,
    actorEmail: ctx.email,
    action: 'PROFILE_UPDATE_NAME',
    resourceType: 'app_users',
    resourceId: ctx.userId,
  });

  revalidatePath('/configuracoes');
  return { ok: true, name: cleanName };
}
