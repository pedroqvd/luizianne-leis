export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { getUserAccessContext } from '@/lib/auth-guard';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  ConfiguracoesClient,
  type AuditLogRow,
  type ConnectorRow,
  type MemberRow,
  type NotificationAreaRow,
} from './ConfiguracoesClient';

export default async function ConfiguracoesPage({
  searchParams,
}: {
  searchParams?: { tab?: string };
}) {
  const ctx = await getUserAccessContext();
  if (!ctx.userId) {
    redirect('/login');
  }

  const admin = createAdminClient();
  const { data: meProfile } = await admin
    .from('app_users')
    .select('id, email, name, role')
    .eq('id', ctx.userId)
    .maybeSingle();

  const currentUser = {
    id: ctx.userId,
    email: meProfile?.email ?? ctx.email ?? '',
    name: meProfile?.name ?? (ctx.email?.split('@')[0] || 'Usuário'),
    role: ctx.isAdmin ? 'admin' : 'member',
  };

  if (!ctx.isAdmin) {
    return (
      <ConfiguracoesClient
        isAdmin={false}
        currentUser={currentUser}
        initialTab="conta"
        members={[]}
        areas={[]}
        subscriptions={{}}
        tabPermissions={{}}
        connectors={[]}
        auditLogs={[]}
      />
    );
  }

  const [
    health,
    { data: users },
    { data: areas },
    { data: subs },
    { data: tabPerms },
    logsExtRes,
    backupSettingRes,
  ] = await Promise.all([
    api<any>('/admin/integrations-health').catch(() => null),
    admin.from('app_users').select('*').order('created_at'),
    admin.from('notification_areas').select('id, slug, label').order('id'),
    admin.from('user_subscriptions').select('user_id, area_id, enabled'),
    admin.from('user_tab_permissions').select('user_id, tab_slug, enabled'),
    admin
      .from('security_audit_logs')
      .select('id, actor_email, action, resource_type, resource_id, severity, ip_hash, prev_hash, row_hash, created_at')
      .order('id', { ascending: false })
      .limit(150),
    admin
      .from('cabinet_settings')
      .select('value')
      .eq('key', 'last_manual_backup_at')
      .maybeSingle(),
  ]);

  let logs: any[] = logsExtRes.data ?? [];
  if (logsExtRes.error) {
    const fallbackLogs = await admin
      .from('security_audit_logs')
      .select('id, actor_email, action, resource_type, resource_id, created_at')
      .order('id', { ascending: false })
      .limit(150);
    logs = fallbackLogs.data ?? [];
  }

  let chainVerified = true;
  for (let i = 0; i < logs.length - 1; i++) {
    const curr = logs[i];
    const older = logs[i + 1];
    if (
      curr?.prev_hash &&
      older?.row_hash &&
      Number(curr.id) === Number(older.id) + 1 &&
      curr.prev_hash !== older.row_hash
    ) {
      chainVerified = false;
      break;
    }
  }

  const subsMap: Record<string, boolean> = {};
  for (const s of subs ?? []) {
    subsMap[`${s.user_id}:${s.area_id}`] = Boolean(s.enabled);
  }

  const permsMap: Record<string, Record<string, boolean>> = {};
  for (const p of tabPerms ?? []) {
    if (!permsMap[p.user_id]) permsMap[p.user_id] = {};
    permsMap[p.user_id][p.tab_slug] = Boolean(p.enabled);
  }

  const m = health?.metrics ?? {};
  const connectors: ConnectorRow[] = [
    {
      key: 'senado',
      name: 'Senado Federal — Dados Abertos',
      source: 'legis.senado.leg.br',
      records: Number(m.senado_materias ?? 0) + Number(m.senado_votacoes ?? 0),
      lastSync: m.senado_last_sync ?? null,
      status:
        health?.senadora?.status === 'awaiting_posse_2027'
          ? 'Pronto (aguardando posse 2027)'
          : 'Operacional',
      syncTarget: 'senado',
    },
    {
      key: 'camara',
      name: 'Câmara dos Deputados — Acervo',
      source: 'dadosabertos.camara.leg.br',
      records: Number(m.camara_propositions ?? 0),
      lastSync: m.camara_last_sync ?? null,
      status: 'Operacional',
      syncTarget: 'camara',
    },
    {
      key: 'pncp',
      name: 'PNCP — Editais Federais',
      source: 'pncp.gov.br/api',
      records: Number(m.pncp_editais ?? 0),
      lastSync: m.pncp_last_sync ?? null,
      status: 'Operacional',
      syncTarget: 'editais',
    },
    {
      key: 'transparencia',
      name: 'Portal da Transparência — Emendas',
      source: 'api.portaldatransparencia.gov.br',
      records: Number(m.transparencia_emendas ?? 0),
      lastSync: m.transparencia_last_sync ?? null,
      status: 'Operacional',
      syncTarget: 'emendas',
    },
    {
      key: 'tse',
      name: 'TSE — Votação Oficial 2026 & 2022',
      source: 'dadosabertos.tse.jus.br',
      records: Number(m.tse_2026_municipios ?? 184),
      lastSync: health?.checked_at ?? null,
      status: '184/184 Municípios',
    },
    {
      key: 'outbox',
      name: 'Fila de Eventos & Notificações',
      source: 'PostgreSQL Outbox',
      records: Number(m.outbox_pending ?? 0),
      lastSync: health?.checked_at ?? null,
      status:
        Number(m.outbox_dead_letter ?? 0) > 0
          ? `${m.outbox_dead_letter} falha(s)`
          : '0 falhas',
      hasWarning: Number(m.outbox_dead_letter ?? 0) > 0,
    },
  ];

  return (
    <ConfiguracoesClient
      isAdmin
      currentUser={currentUser}
      initialTab={searchParams?.tab}
      members={(users ?? []) as MemberRow[]}
      areas={(areas ?? []) as NotificationAreaRow[]}
      subscriptions={subsMap}
      tabPermissions={permsMap}
      connectors={connectors}
      checkedAt={health?.checked_at ?? null}
      auditLogs={logs as AuditLogRow[]}
      chainVerified={chainVerified}
      lastBackupAt={backupSettingRes.data?.value ?? null}
    />
  );
}
