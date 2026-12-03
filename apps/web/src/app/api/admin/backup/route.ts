import { NextRequest, NextResponse } from 'next/server';
import * as crypto from 'node:crypto';
import * as zlib from 'node:zlib';
import { getUserAccessContext, logSecurityAudit } from '@/lib/auth-guard';
import { checkRateLimit } from '@/lib/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function csvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
}

export async function GET(request: NextRequest) {
  const ctx = await getUserAccessContext();
  if (!ctx.userId) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }
  if (!ctx.isAdmin) {
    return NextResponse.json({ error: 'Acesso restrito a administradores.' }, { status: 403 });
  }

  const rl = await checkRateLimit({
    key: `admin-backup:${ctx.userId}`,
    maxAttempts: 10,
    windowSeconds: 3600,
    blockSeconds: 3600,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Limite de downloads de backup atingido nesta hora. Aguarde alguns minutos.' },
      { status: 429 },
    );
  }

  const format = request.nextUrl.searchParams.get('format') === 'csv' ? 'csv' : 'json';
  const admin = createAdminClient();
  const exportedAt = new Date().toISOString();
  const dateStamp = exportedAt.slice(0, 10);

  const [
    presenceRecords,
    presenceAttendees,
    cabinetContacts,
    demands,
    demandUpdates,
    emendasOrc,
    emendaTracking,
    emendaAllocations,
    emendaDocumentos,
    stakeholders,
    municipalAuthorities,
    authorityDemands,
    editalTracking,
    appUsers,
    userTabPermissions,
    userSubscriptions,
    cabinetSettings,
    auditLogs,
  ] = await Promise.all([
    admin.from('presence_records').select('*').order('id', { ascending: true }).limit(10000),
    admin.from('presence_attendees').select('*').order('id', { ascending: true }).limit(30000),
    admin.from('cabinet_contacts').select('*').order('id', { ascending: true }).limit(20000),
    admin.from('demands').select('*').order('id', { ascending: true }).limit(10000),
    admin.from('demand_updates').select('*').order('id', { ascending: true }).limit(25000),
    admin.from('emendas_orcamentarias').select('*').order('id', { ascending: true }).limit(10000),
    admin.from('emenda_tracking').select('*').order('emenda_id', { ascending: true }).limit(10000),
    admin.from('emenda_allocations').select('*').order('id', { ascending: true }).limit(20000),
    admin.from('emenda_documentos').select('*').order('id', { ascending: true }).limit(20000),
    admin.from('stakeholders').select('*').order('id', { ascending: true }).limit(10000),
    admin.from('municipal_authorities').select('*').order('id', { ascending: true }).limit(5000),
    admin.from('authority_demands').select('*').order('id', { ascending: true }).limit(10000),
    admin.from('edital_authority_tracking').select('*').order('id', { ascending: true }).limit(10000),
    admin.from('app_users').select('*').order('created_at', { ascending: true }),
    admin.from('user_tab_permissions').select('*'),
    admin.from('user_subscriptions').select('*'),
    admin.from('cabinet_settings').select('*'),
    admin.from('security_audit_logs').select('*').order('id', { ascending: false }).limit(5000),
  ]);

  await admin
    .from('cabinet_settings')
    .upsert({
      key: 'last_manual_backup_at',
      value: exportedAt,
      updated_at: exportedAt,
    });

  await logSecurityAudit({
    actorId: ctx.userId,
    actorEmail: ctx.email,
    action: 'CABINET_BACKUP_EXPORT',
    resourceType: 'backup',
    resourceId: dateStamp,
    severity: 'critical',
    metadata: {
      format,
      counts: {
        presence_records: presenceRecords.data?.length ?? 0,
        demands: demands.data?.length ?? 0,
        emenda_tracking: emendaTracking.data?.length ?? 0,
        cabinet_contacts: cabinetContacts.data?.length ?? 0,
      },
    },
  });

  if (format === 'csv') {
    const lines: string[] = [];
    lines.push(
      [
        'Modulo',
        'ID',
        'Data',
        'Municipio_IBGE',
        'Titulo_ou_Visitante',
        'Orgao_ou_Solicitante',
        'Contato',
        'Status_ou_Etapa',
        'Setor',
        'Valor_RS',
        'Detalhes_Pauta_Encaminhamento',
      ].join(';'),
    );

    for (const p of presenceRecords.data ?? []) {
      lines.push(
        [
          csvCell('PRESENCA'),
          csvCell(p.id),
          csvCell(p.date),
          csvCell(p.municipality_ibge),
          csvCell(p.participants || p.title),
          csvCell(p.location),
          csvCell(''),
          csvCell(p.reception_status),
          csvCell(p.sector),
          csvCell(''),
          csvCell([p.pauta, p.encaminhamento, p.notes].filter(Boolean).join(' | ')),
        ].join(';'),
      );
    }

    for (const c of cabinetContacts.data ?? []) {
      lines.push(
        [
          csvCell('CONTATO_GABINETE'),
          csvCell(c.id),
          csvCell(c.last_visit_at),
          csvCell(c.municipality_ibge),
          csvCell(c.full_name),
          csvCell([c.organization_name, c.role_title].filter(Boolean).join(' - ')),
          csvCell([c.phone, c.email, c.social_handle].filter(Boolean).join(' / ')),
          csvCell(`${c.visits_count ?? 1} visita(s)`),
          csvCell(''),
          csvCell(''),
          csvCell(c.locality_raw),
        ].join(';'),
      );
    }

    for (const d of demands.data ?? []) {
      lines.push(
        [
          csvCell('DEMANDA'),
          csvCell(d.id),
          csvCell(d.created_at?.slice(0, 10)),
          csvCell(d.municipality_ibge),
          csvCell(d.title),
          csvCell(d.requester_name),
          csvCell(d.requester_contact),
          csvCell(d.status),
          csvCell(d.sector || d.category),
          csvCell(d.estimated_value),
          csvCell([d.protocol_number, d.description, d.notes].filter(Boolean).join(' | ')),
        ].join(';'),
      );
    }

    for (const a of emendaAllocations.data ?? []) {
      lines.push(
        [
          csvCell('EMENDA_DESTINACAO'),
          csvCell(a.emenda_id),
          csvCell(a.data_repasse || a.delivered_at || a.updated_at?.slice(0, 10)),
          csvCell(a.municipality_ibge),
          csvCell(a.objeto_especifico || a.tipo_destinacao),
          csvCell([a.entidade_nome, a.municipality_name].filter(Boolean).join(' / ')),
          csvCell(a.entidade_cnpj),
          csvCell(a.execution_stage),
          csvCell(a.sector),
          csvCell(a.valor_repassado_pago ?? a.valor_indicado),
          csvCell([a.documento_repasse, a.delivery_description, a.bottleneck_reason].filter(Boolean).join(' | ')),
        ].join(';'),
      );
    }

    for (const e of emendaTracking.data ?? []) {
      lines.push(
        [
          csvCell('EMENDA_RASTREIO'),
          csvCell(e.emenda_id),
          csvCell(e.delivered_at || e.updated_at?.slice(0, 10)),
          csvCell(e.real_municipality_ibge),
          csvCell(e.objeto_titulo || e.codigo_emenda),
          csvCell([e.rota_recurso, e.orgao_estadual, e.real_municipality_name].filter(Boolean).join(' - ')),
          csvCell(e.autoria_vinculo),
          csvCell(e.execution_stage),
          csvCell(e.sector),
          csvCell(e.valor_cota_luizianne),
          csvCell([e.instrumento_estadual, e.delivery_description, e.bottleneck_reason, e.tracking_notes].filter(Boolean).join(' | ')),
        ].join(';'),
      );
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="backup-emergencia-gabinete-${dateStamp}.csv"`,
        'Cache-Control': 'private, no-store, max-age=0',
      },
    });
  }

  const tables = {
    presence_records: presenceRecords.data ?? [],
    presence_attendees: presenceAttendees.data ?? [],
    cabinet_contacts: cabinetContacts.data ?? [],
    demands: demands.data ?? [],
    demand_updates: demandUpdates.data ?? [],
    emendas_orcamentarias: (emendasOrc.data ?? []).map(({ payload: _p, ...rest }: any) => rest),
    emenda_tracking: emendaTracking.data ?? [],
    emenda_allocations: emendaAllocations.data ?? [],
    emenda_documentos: (emendaDocumentos.data ?? []).map(({ payload: _p, ...rest }: any) => rest),
    stakeholders: stakeholders.data ?? [],
    municipal_authorities: municipalAuthorities.data ?? [],
    authority_demands: authorityDemands.data ?? [],
    edital_authority_tracking: editalTracking.data ?? [],
    app_users: appUsers.data ?? [],
    user_tab_permissions: userTabPermissions.data ?? [],
    user_subscriptions: userSubscriptions.data ?? [],
    cabinet_settings: (cabinetSettings.data ?? []).filter((s: any) => s.key !== 'reception_pin'),
    security_audit_logs: auditLogs.data ?? [],
  };

  const tablesJson = JSON.stringify(tables);
  const sha256 = crypto.createHash('sha256').update(tablesJson, 'utf8').digest('hex');

  const bundle = JSON.stringify({
    schema_version: '031',
    platform: 'Senadora Luizianne Lins — Plataforma Interna',
    exported_at: exportedAt,
    exported_by: ctx.email,
    sha256_tables: sha256,
    row_counts: Object.fromEntries(
      Object.entries(tables).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]),
    ),
    tables,
  });

  const compressed = zlib.gzipSync(Buffer.from(bundle, 'utf8'), { level: 9 });

  return new NextResponse(compressed, {
    status: 200,
    headers: {
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="backup-gabinete-luizianne-${dateStamp}.json.gz"`,
      'X-Backup-SHA256': sha256,
      'Cache-Control': 'private, no-store, max-age=0',
    },
  });
}
