import { NextResponse } from 'next/server';
import { getUserAccessContext, logSecurityAudit } from '@/lib/auth-guard';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function csvEscape(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
}

export async function GET() {
  const ctx = await getUserAccessContext();
  if (!ctx.userId) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }
  if (!ctx.isAdmin) {
    return NextResponse.json({ error: 'Acesso restrito a administradores.' }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data: logs } = await admin
    .from('security_audit_logs')
    .select('id, created_at, severity, actor_email, action, resource_type, resource_id, ip_hash, prev_hash, row_hash')
    .order('id', { ascending: false })
    .limit(2000);

  await logSecurityAudit({
    actorId: ctx.userId,
    actorEmail: ctx.email,
    action: 'AUDIT_EXPORT_CSV',
    resourceType: 'security_audit_logs',
    severity: 'warning',
    metadata: { exportedRows: logs?.length ?? 0 },
  });

  const header = [
    'ID',
    'Data_Hora_UTC',
    'Severidade',
    'Usuario',
    'Acao',
    'Tipo_Recurso',
    'ID_Recurso',
    'IP_Hash_Anonimo',
    'Hash_Anterior_SHA256',
    'Hash_Registro_SHA256',
  ].join(';');

  const rows = (logs ?? []).map((l: any) =>
    [
      csvEscape(l.id),
      csvEscape(l.created_at),
      csvEscape(l.severity ?? 'info'),
      csvEscape(l.actor_email ?? 'sistema/recepcao'),
      csvEscape(l.action),
      csvEscape(l.resource_type),
      csvEscape(l.resource_id),
      csvEscape(l.ip_hash),
      csvEscape(l.prev_hash),
      csvEscape(l.row_hash),
    ].join(';'),
  );

  const stamp = new Date().toISOString().slice(0, 10);
  const csv = '\uFEFF' + [header, ...rows].join('\r\n');

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="auditoria-seguranca-${stamp}.csv"`,
      'Cache-Control': 'private, no-store, max-age=0',
    },
  });
}
