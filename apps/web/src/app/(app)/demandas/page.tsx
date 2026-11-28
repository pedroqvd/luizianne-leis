export const dynamic = 'force-dynamic';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess } from '@/lib/auth-guard';
import { DemandasClient } from './DemandasClient';

export default async function DemandasPage({
  searchParams,
}: {
  searchParams?: { id?: string; setor?: string; tipo?: string };
}) {
  await requireTabAccess('demandas');

  const admin = createAdminClient();
  const [
    { data: rawDemands },
    { data: members },
    { data: rawMuns },
    { data: rawStkSummary },
    { data: rawPresences },
  ] = await Promise.all([
    admin
      .from('demands')
      .select('*, assignee:assigned_to(name)')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(500),
    admin.from('app_users').select('id, name, email').order('name'),
    admin.from('ceara_municipalities').select('id, ibge_code, name'),
    admin
      .from('v_stakeholder_relationship_summary')
      .select('id, name, short_name, type, meetings_count, demands_count, emendas_pago_total'),
    admin.from('presence_records').select('id, date, attended_by'),
  ]);

  const munMap = new Map<number, { name: string; ibge_code: string }>();
  for (const m of rawMuns ?? []) munMap.set(m.id, m);

  const stkMap = new Map<number, any>();
  for (const s of rawStkSummary ?? []) stkMap.set(s.id, s);

  const presMap = new Map<number, { date: string; attended_by: string[] | null }>();
  for (const p of rawPresences ?? []) presMap.set(p.id, p);

  const enriched = (rawDemands ?? []).map((d: any) => {
    const mun = d.municipality_id ? munMap.get(d.municipality_id) : undefined;
    const stk = d.stakeholder_id ? stkMap.get(d.stakeholder_id) : undefined;
    const pres = d.presence_id ? presMap.get(d.presence_id) : undefined;
    return {
      ...d,
      municipality_name: mun?.name ?? null,
      municipality_ibge: mun?.ibge_code ?? d.municipality_ibge ?? null,
      stakeholder_name: stk?.short_name ?? stk?.name ?? null,
      stakeholder_type: stk?.type ?? null,
      stakeholder_meetings: stk?.meetings_count ?? 0,
      stakeholder_demands: stk?.demands_count ?? 0,
      presence_date: pres?.date ?? null,
      presence_advisors: pres?.attended_by ?? [],
    };
  });

  return (
    <DemandasClient
      demands={enriched}
      members={members ?? []}
      initialSector={searchParams?.setor}
      initialType={searchParams?.tipo}
      highlightId={searchParams?.id ? Number(searchParams.id) : undefined}
    />
  );
}
