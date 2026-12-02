export const dynamic = 'force-dynamic';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess } from '@/lib/auth-guard';
import {
  normalizeProtectedAttachmentList,
  normalizeProtectedAttachmentUrl,
} from '@/lib/storage-security';
import {
  PresenceClient,
  type AttendeeRowView,
  type LinkedDemandStub,
  type PresenceRecordView,
} from './PresenceClient';
import type { DirectoryContact, StakeholderOpt } from './PresenceForm';

export default async function PresencaPage({
  searchParams,
}: {
  searchParams?: { tab?: string; q?: string; municipio?: string };
}) {
  const { isAdmin } = await requireTabAccess('presenca');

  const admin = createAdminClient();

  const [
    { data: rawRecords },
    { data: rawAttendees },
    { data: rawContacts },
    { data: rawDemands },
    { data: rawMuns },
    { data: rawStks },
    { data: pinRow },
  ] = await Promise.all([
    admin
      .from('presence_records')
      .select('*')
      .order('date', { ascending: false })
      .order('id', { ascending: false })
      .limit(500),
    admin
      .from('presence_attendees')
      .select('*')
      .order('position_order', { ascending: true })
      .limit(2000),
    admin
      .from('cabinet_contacts')
      .select('*')
      .order('visits_count', { ascending: false })
      .order('last_visit_at', { ascending: false })
      .limit(1000),
    admin
      .from('demands')
      .select('id, presence_id, title, status, demand_type, protocol_number')
      .not('presence_id', 'is', null)
      .limit(1000),
    admin
      .from('ceara_municipalities')
      .select('id, ibge_code, name, votes_senado_2026, rank_senado_2026')
      .order('name'),
    admin
      .from('v_stakeholder_relationship_summary')
      .select(
        'id, name, short_name, type, municipality_ibge, meetings_count, demands_count, emendas_pago_total',
      )
      .eq('active', true)
      .order('name'),
    admin.from('cabinet_settings').select('value').eq('key', 'reception_pin').maybeSingle(),
  ]);

  const munById = new Map<number, any>();
  for (const m of rawMuns ?? []) munById.set(m.id, m);

  const stkById = new Map<number, any>();
  for (const s of rawStks ?? []) stkById.set(s.id, s);

  const visitsByContactId = new Map<number, number>();
  for (const c of rawContacts ?? []) visitsByContactId.set(c.id, c.visits_count ?? 1);

  const attendeesByPresence = new Map<number, AttendeeRowView[]>();
  for (const a of rawAttendees ?? []) {
    const mun = a.municipality_id ? munById.get(a.municipality_id) : undefined;
    const item: AttendeeRowView = {
      id: a.id,
      presence_id: a.presence_id,
      contact_id: a.contact_id,
      attendee_name: a.attendee_name,
      organization_name: a.organization_name,
      role_title: a.role_title,
      phone: a.phone,
      email: a.email,
      social_handle: a.social_handle,
      locality_raw: a.locality_raw,
      municipality_name: mun?.name ?? null,
      municipality_ibge: mun?.ibge_code ?? a.municipality_ibge ?? null,
      visits_count: a.contact_id ? (visitsByContactId.get(a.contact_id) ?? 1) : 1,
    };
    const arr = attendeesByPresence.get(a.presence_id) ?? [];
    arr.push(item);
    attendeesByPresence.set(a.presence_id, arr);
  }

  const demandsByPresence = new Map<number, LinkedDemandStub[]>();
  for (const d of rawDemands ?? []) {
    if (!d.presence_id) continue;
    const arr = demandsByPresence.get(d.presence_id) ?? [];
    arr.push(d as LinkedDemandStub);
    demandsByPresence.set(d.presence_id, arr);
  }

  const records: PresenceRecordView[] = (rawRecords ?? []).map((r: any) => {
    const mun = r.municipality_id ? munById.get(r.municipality_id) : undefined;
    const stk = r.stakeholder_id ? stkById.get(r.stakeholder_id) : undefined;
    return {
      ...r,
      photo_url: normalizeProtectedAttachmentUrl(r.photo_url),
      attachment_urls: normalizeProtectedAttachmentList(r.attachment_urls, 6),
      municipality_name: mun?.name ?? null,
      municipality_ibge: mun?.ibge_code ?? r.municipality_ibge ?? null,
      stakeholder_name: stk?.short_name ?? stk?.name ?? null,
      stakeholder_type: stk?.type ?? null,
      attendees: attendeesByPresence.get(r.id) ?? [],
      demands: demandsByPresence.get(r.id) ?? [],
    };
  });

  const contacts: DirectoryContact[] = (rawContacts ?? []).map((c: any) => {
    const mun = c.municipality_id ? munById.get(c.municipality_id) : undefined;
    return {
      id: c.id,
      full_name: c.full_name,
      organization_name: c.organization_name,
      role_title: c.role_title,
      phone: c.phone,
      email: c.email,
      social_handle: c.social_handle,
      locality_raw: c.locality_raw,
      municipality_ibge: mun?.ibge_code ?? c.municipality_ibge ?? null,
      municipality_name: mun?.name ?? null,
      visits_count: c.visits_count ?? 1,
      last_visit_at: c.last_visit_at,
    };
  });

  return (
    <PresenceClient
      isAdmin={isAdmin}
      records={records}
      contacts={contacts}
      municipalities={rawMuns ?? []}
      stakeholders={(rawStks ?? []) as StakeholderOpt[]}
      receptionPin={pinRow?.value ?? '1800'}
      initialTab={searchParams?.tab}
      initialQuery={searchParams?.q}
      initialMunicipalityIbge={searchParams?.municipio}
    />
  );
}
