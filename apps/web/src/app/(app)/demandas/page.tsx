export const dynamic = 'force-dynamic';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess } from '@/lib/auth-guard';
import {
  normalizeProtectedAttachmentList,
  normalizeProtectedAttachmentUrl,
} from '@/lib/storage-security';
import { DemandasClient } from './DemandasClient';

export default async function DemandasPage({
  searchParams,
}: {
  searchParams?: { id?: string; setor?: string; tipo?: string; municipio?: string };
}) {
  const { userId, isAdmin } = await requireTabAccess('demandas');

  const admin = createAdminClient();
  const [
    { data: rawDemands },
    { data: members },
    { data: rawMuns },
    { data: rawStkSummary },
    { data: rawPresences },
    { data: rawUpdates },
    { data: rawEmendas },
    { data: rawSenado },
    { data: rawProps },
    { data: rawTrackMatches },
    { data: rawOpenEditais },
  ] = await Promise.all([
    admin
      .from('demands')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(600),
    admin.from('app_users').select('id, name, email').order('name'),
    admin.from('ceara_municipalities').select('id, ibge_code, name').order('name'),
    admin
      .from('v_stakeholder_relationship_summary')
      .select(
        'id, name, short_name, type, municipality_ibge, meetings_count, demands_count, emendas_pago_total',
      )
      .order('name'),
    admin.from('presence_records').select('id, date, attended_by'),
    admin
      .from('demand_updates')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1200),
    admin
      .from('emendas_orcamentarias')
      .select('id, ano, codigo_emenda, numero_emenda, municipio, valor_dotacao, valor_pago')
      .order('ano', { ascending: false })
      .limit(300),
    admin
      .from('senado_materias')
      .select('id, identificacao, ementa, situacao_atual')
      .order('ano', { ascending: false })
      .limit(200),
    admin
      .from('propositions')
      .select('id, type, number, year, status')
      .order('year', { ascending: false })
      .limit(200),
    admin
      .from('edital_authority_tracking')
      .select('edital_id, real_demand_id, match_score')
      .not('real_demand_id', 'is', null),
    admin
      .from('editais')
      .select('id, titulo, ministerio, situacao, data_encerramento')
      .eq('situacao', 'aberto'),
  ]);

  const userMap = new Map<string, { id: string; name: string | null; email: string }>();
  for (const u of members ?? []) userMap.set(u.id, u);

  const munMap = new Map<number, { id: number; name: string; ibge_code: string }>();
  for (const m of rawMuns ?? []) munMap.set(m.id, m);

  const stkMap = new Map<number, any>();
  for (const s of rawStkSummary ?? []) stkMap.set(s.id, s);

  const presMap = new Map<number, { date: string; attended_by: string[] | null }>();
  for (const p of rawPresences ?? []) presMap.set(p.id, p);

  const updatesByDemand = new Map<number, any[]>();
  for (const u of rawUpdates ?? []) {
    if (u.is_confidential && !isAdmin && u.author_id !== userId) {
      continue;
    }
    const arr = updatesByDemand.get(u.demand_id) ?? [];
    arr.push({
      ...u,
      attachment_url: normalizeProtectedAttachmentUrl(u.attachment_url),
    });
    updatesByDemand.set(u.demand_id, arr);
  }

  const openEditalMap = new Map<number, any>();
  for (const ed of rawOpenEditais ?? []) openEditalMap.set(ed.id, ed);

  const matchedEditaisByDemand = new Map<number, any[]>();
  for (const tm of rawTrackMatches ?? []) {
    if (!tm.real_demand_id) continue;
    const ed = openEditalMap.get(tm.edital_id);
    if (!ed) continue;
    const arr = matchedEditaisByDemand.get(tm.real_demand_id) ?? [];
    if (!arr.some((x) => x.id === ed.id)) {
      arr.push({ ...ed, match_score: tm.match_score });
    }
    matchedEditaisByDemand.set(tm.real_demand_id, arr);
  }

  const enriched = (rawDemands ?? []).map((d: any) => {
    const mun = d.municipality_id ? munMap.get(d.municipality_id) : undefined;
    const stk = d.stakeholder_id ? stkMap.get(d.stakeholder_id) : undefined;
    const pres = d.presence_id ? presMap.get(d.presence_id) : undefined;
    const assigneeUser = d.assigned_to ? userMap.get(d.assigned_to) : undefined;
    return {
      ...d,
      confidential_notes: isAdmin || d.created_by === userId ? d.confidential_notes : null,
      attachment_urls: normalizeProtectedAttachmentList(d.attachment_urls, 8),
      assignee: assigneeUser ? { name: assigneeUser.name ?? assigneeUser.email } : null,
      municipality_name: mun?.name ?? null,
      municipality_ibge: mun?.ibge_code ?? d.municipality_ibge ?? null,
      stakeholder_name: stk?.short_name ?? stk?.name ?? null,
      stakeholder_type: stk?.type ?? null,
      stakeholder_meetings: stk?.meetings_count ?? 0,
      stakeholder_demands: stk?.demands_count ?? 0,
      presence_date: pres?.date ?? null,
      presence_advisors: pres?.attended_by ?? [],
      updates: updatesByDemand.get(d.id) ?? [],
      matched_editais: matchedEditaisByDemand.get(d.id) ?? [],
    };
  });

  return (
    <DemandasClient
      demands={enriched}
      members={members ?? []}
      municipalities={rawMuns ?? []}
      stakeholders={rawStkSummary ?? []}
      emendasOptions={rawEmendas ?? []}
      senadoOptions={rawSenado ?? []}
      camaraOptions={rawProps ?? []}
      initialSector={searchParams?.setor}
      initialType={searchParams?.tipo}
      initialMunicipioIbge={searchParams?.municipio}
      highlightId={searchParams?.id ? Number(searchParams.id) : undefined}
    />
  );
}
