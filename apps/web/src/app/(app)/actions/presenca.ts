'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess, logSecurityAudit } from '@/lib/auth-guard';
import { revalidatePath } from 'next/cache';

const ALLOWED_LOCATIONS = new Set(['brasilia', 'fortaleza', 'interior', 'ceara', 'outro']);
const ALLOWED_TYPES = new Set([
  'expediente',
  'reuniao',
  'evento',
  'audiencia',
  'sessao',
  'comissao',
  'outro',
]);
const ALLOWED_SECTORS = new Set([
  'saude',
  'educacao',
  'cultura',
  'direitos_humanos',
  'mulheres_juventude',
  'agricultura_recursos_hidricos',
  'infraestrutura',
]);
const ALLOWED_DEMAND_TYPES = new Set([
  'pedido_emenda',
  'apoio_lei',
  'edital_ministerio',
  'audiencia_agenda',
  'oficio_indicacao',
]);
const ALLOWED_URGENCIES = new Set(['urgente', 'alta', 'normal', 'baixa']);

const ALLOWED_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

function normalizeTextKey(v: string): string {
  return (v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildContactKey(name: string, phoneDigits: string | null, org?: string | null): string {
  const nname = normalizeTextKey(name);
  const firstTok = (nname.split(' ')[0] ?? 'visitante').slice(0, 4).toLowerCase();
  if (phoneDigits && phoneDigits.length >= 8) {
    return `tel-${phoneDigits}-${firstTok}`;
  }
  const orgSlug = normalizeTextKey(org ?? '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .slice(0, 20);
  return `nm-${nname.toLowerCase().replace(/\s+/g, '-').slice(0, 40)}-${orgSlug}`;
}

export interface AttendeeInput {
  attendee_name: string;
  organization_name?: string;
  role_title?: string;
  phone?: string;
  email?: string;
  social_handle?: string;
  locality_raw?: string;
  municipality_ibge?: string;
  stakeholder_id?: number | null;
  observations?: string;
}

export interface CreatePresencePayload {
  location: 'brasilia' | 'fortaleza' | 'interior';
  date: string;
  type: string;
  pauta?: string;
  encaminhamento?: string;
  attended_by?: string[];
  sector?: string;
  municipality_ibge?: string;
  stakeholder_id?: number | null;
  notes?: string;
  photo_url?: string;
  attendees?: AttendeeInput[];
  create_demand?: {
    enabled: boolean;
    demand_type?: string;
    urgency?: string;
    protocol_number?: string;
  };
}

export async function uploadPresencePhoto(formData: FormData): Promise<string> {
  await requireTabAccess('presenca', { isAction: true });

  const file = formData.get('photo') as File | null;
  if (!file) throw new Error('Nenhum arquivo enviado');

  const safeExt = ALLOWED_MIMES[file.type];
  if (!safeExt) {
    throw new Error('Formato de imagem inválido. Use JPG, PNG ou WEBP.');
  }
  if (file.size > MAX_PHOTO_BYTES) {
    throw new Error('A imagem deve ter no máximo 5 MB.');
  }

  const admin = createAdminClient();
  await admin.storage
    .createBucket('presence-photos', { public: true, fileSizeLimit: MAX_PHOTO_BYTES })
    .catch(() => undefined);

  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${safeExt}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  const { error: uploadError } = await admin.storage
    .from('presence-photos')
    .upload(path, bytes, { upsert: false, contentType: file.type });

  if (uploadError) {
    throw new Error(`Erro ao enviar foto: ${uploadError.message}`);
  }

  const { data } = admin.storage.from('presence-photos').getPublicUrl(path);
  return data.publicUrl;
}

export async function createPresenceRecord(data: CreatePresencePayload) {
  const { userId, email } = await requireTabAccess('presenca', { isAction: true });

  if (!ALLOWED_LOCATIONS.has(data.location)) {
    throw new Error('Localidade inválida');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    throw new Error('Data inválida');
  }
  const safeType = ALLOWED_TYPES.has(data.type) ? data.type : 'reuniao';
  const safePauta = data.pauta ? String(data.pauta).trim().slice(0, 2000) : null;
  const safeEnc = data.encaminhamento ? String(data.encaminhamento).trim().slice(0, 2000) : null;
  const safeNotes = data.notes
    ? String(data.notes).trim().slice(0, 2000)
    : [safePauta ? `Pauta: ${safePauta}` : null, safeEnc ? `Encaminhamento: ${safeEnc}` : null]
        .filter(Boolean)
        .join('\n') || null;
  const safeSector = data.sector && ALLOWED_SECTORS.has(data.sector) ? data.sector : 'infraestrutura';
  const safeAttendedBy = Array.isArray(data.attended_by)
    ? data.attended_by
        .map((x) => String(x).trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  let safePhotoUrl: string | null = null;
  if (data.photo_url) {
    try {
      const parsed = new URL(data.photo_url);
      if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co')) {
        safePhotoUrl = data.photo_url;
      }
    } catch {
      throw new Error('URL de foto inválida');
    }
  }

  const admin = createAdminClient();

  // Resolve municípios do Ceará para cruzar automaticamente localidade -> municipality_id
  const { data: allMuns } = await admin
    .from('ceara_municipalities')
    .select('id, ibge_code, name');
  const munByIbge = new Map<string, { id: number; ibge_code: string; name: string }>();
  const munByNorm = new Map<string, { id: number; ibge_code: string; name: string }>();
  for (const m of allMuns ?? []) {
    munByIbge.set(m.ibge_code, m);
    munByNorm.set(normalizeTextKey(m.name), m);
  }

  function matchMun(ibge?: string | null, locRaw?: string | null) {
    if (ibge && munByIbge.has(ibge)) return munByIbge.get(ibge)!;
    if (locRaw) {
      const nl = normalizeTextKey(locRaw).replace(/\b(CE|CEARA)\b/g, '').trim();
      if (munByNorm.has(nl)) return munByNorm.get(nl)!;
    }
    return null;
  }

  const rawAttendees = (data.attendees ?? []).filter((a) => a.attendee_name?.trim());
  const headerMun =
    matchMun(data.municipality_ibge, null) ??
    rawAttendees.map((a) => matchMun(a.municipality_ibge, a.locality_raw)).find(Boolean) ??
    null;

  let headerStakeholderId = data.stakeholder_id ?? null;
  if (!headerStakeholderId && headerMun) {
    const anyPrefeitura = rawAttendees.some((a) => {
      const oc = normalizeTextKey(`${a.organization_name ?? ''} ${a.role_title ?? ''}`);
      return oc.includes('PREFEIT') || oc.includes('SECRETARI') || oc.includes('PRIMEIRA DAMA');
    });
    if (anyPrefeitura) {
      const { data: prefStk } = await admin
        .from('stakeholders')
        .select('id')
        .eq('municipality_id', headerMun.id)
        .eq('type', 'prefeitura')
        .maybeSingle();
      if (prefStk) headerStakeholderId = prefStk.id;
    }
  }

  const participantsSummary =
    rawAttendees
      .map(
        (a) =>
          `${a.attendee_name.trim()}${a.organization_name?.trim() ? ` (${a.organization_name.trim()})` : ''}`,
      )
      .join(', ') || null;

  const firstContext =
    rawAttendees[0]?.organization_name?.trim() ||
    headerMun?.name ||
    rawAttendees[0]?.attendee_name?.trim() ||
    'Gabinete';

  const title = safePauta ?? `Atendimento no Gabinete — ${firstContext}`;

  const { data: row, error } = await admin
    .from('presence_records')
    .insert({
      location: data.location,
      date: data.date,
      type: safeType,
      title,
      pauta: safePauta,
      encaminhamento: safeEnc,
      attended_by: safeAttendedBy,
      attendees_count: Math.max(rawAttendees.length, 1),
      participants: participantsSummary,
      sector: safeSector,
      municipality_id: headerMun?.id ?? null,
      municipality_ibge: headerMun?.ibge_code ?? null,
      stakeholder_id: headerStakeholderId,
      notes: safeNotes,
      photo_url: safePhotoUrl,
      created_by: userId,
    })
    .select('*, creator:created_by(name)')
    .single();
  if (error) throw new Error(error.message);

  // Grava cada indivíduo presente na folha e atualiza o diretório cabinet_contacts
  const insertedAttendees: any[] = [];
  for (let i = 0; i < rawAttendees.length; i++) {
    const a = rawAttendees[i];
    const name = a.attendee_name.trim().slice(0, 180);
    const org = a.organization_name?.trim().slice(0, 180) || null;
    const role = a.role_title?.trim().slice(0, 140) || null;
    const phone = a.phone?.trim().slice(0, 80) || null;
    const digitsRaw = (phone ?? '').replace(/\D/g, '').slice(0, 13);
    const digits = digitsRaw.length >= 8 ? digitsRaw : null;
    const emailVal = a.email?.trim().slice(0, 140) || null;
    const social = a.social_handle?.trim().slice(0, 140) || null;
    const locRaw = a.locality_raw?.trim().slice(0, 120) || headerMun?.name || null;
    const obs = a.observations?.trim().slice(0, 500) || null;
    const attMun = matchMun(a.municipality_ibge, locRaw) ?? headerMun;
    const attStkId = a.stakeholder_id ?? headerStakeholderId;

    const ckey = buildContactKey(name, digits, org);
    const { data: contactRow } = await admin
      .from('cabinet_contacts')
      .upsert(
        {
          contact_key: ckey,
          full_name: name,
          normalized_name: normalizeTextKey(name),
          organization_name: org,
          role_title: role,
          phone,
          phone_digits: digits,
          email: emailVal,
          social_handle: social,
          locality_raw: locRaw,
          stakeholder_id: attStkId,
          municipality_id: attMun?.id ?? null,
          municipality_ibge: attMun?.ibge_code ?? null,
        },
        { onConflict: 'contact_key' },
      )
      .select('id, visits_count')
      .single();

    const { data: paRow } = await admin
      .from('presence_attendees')
      .insert({
        presence_id: row.id,
        position_order: i + 1,
        contact_id: contactRow?.id ?? null,
        stakeholder_id: attStkId,
        municipality_id: attMun?.id ?? null,
        municipality_ibge: attMun?.ibge_code ?? null,
        attendee_name: name,
        organization_name: org,
        role_title: role,
        phone,
        email: emailVal,
        social_handle: social,
        locality_raw: locRaw,
        observations: obs,
      })
      .select('*')
      .single();

    if (paRow) insertedAttendees.push(paRow);
  }

  let createdDemand: any = null;
  if (data.create_demand?.enabled && (safePauta || safeEnc)) {
    const dtype =
      data.create_demand.demand_type && ALLOWED_DEMAND_TYPES.has(data.create_demand.demand_type)
        ? data.create_demand.demand_type
        : 'pedido_emenda';
    const urg =
      data.create_demand.urgency && ALLOWED_URGENCIES.has(data.create_demand.urgency)
        ? data.create_demand.urgency
        : 'normal';
    const proto = data.create_demand.protocol_number?.trim().slice(0, 60) || null;
    const firstAtt = rawAttendees[0];
    const reqName = firstAtt
      ? `${firstAtt.attendee_name.trim()}${firstAtt.organization_name?.trim() ? ` (${firstAtt.organization_name.trim()})` : ''}`
      : null;
    const reqContact = firstAtt?.phone?.trim() || firstAtt?.email?.trim() || null;

    const { data: demRow } = await admin
      .from('demands')
      .insert({
        presence_id: row.id,
        title: (safePauta ?? safeEnc ?? title).slice(0, 240),
        requester_name: reqName,
        requester_contact: reqContact,
        description: safePauta,
        category: safeSector,
        sector: safeSector,
        demand_type: dtype,
        status: safeEnc ? 'em_andamento' : 'novo',
        priority: urg,
        urgency: urg,
        importance: dtype === 'pedido_emenda' ? 'estrategica' : 'alta',
        protocol_number: proto,
        notes: safeEnc,
        stakeholder_id: headerStakeholderId,
        municipality_id: headerMun?.id ?? null,
        municipality_ibge: headerMun?.ibge_code ?? null,
        created_by: userId,
      })
      .select('*')
      .single();
    createdDemand = demRow;
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'PRESENCE_CREATE',
    resourceType: 'presence_records',
    resourceId: row.id,
    metadata: {
      location: data.location,
      date: data.date,
      attendees: rawAttendees.length,
      demandCreated: Boolean(createdDemand),
    },
  });

  revalidatePath('/presenca');
  revalidatePath('/demandas');
  revalidatePath('/territorio');
  revalidatePath('/');
  return { ...row, presence_attendees: insertedAttendees, linked_demand: createdDemand };
}

/**
 * Converte em 1 clique uma Reunião/Presença existente em uma Demanda vinculada!
 */
export async function createDemandFromPresence(
  presenceId: number,
  options?: { demand_type?: string; urgency?: string },
) {
  const { userId, email } = await requireTabAccess('presenca', { isAction: true });
  const admin = createAdminClient();

  const { data: pr } = await admin
    .from('presence_records')
    .select('*, presence_attendees(*)')
    .eq('id', presenceId)
    .single();
  if (!pr) throw new Error('Registro de presença não encontrado');

  const firstAtt = (pr.presence_attendees ?? [])[0];
  const reqName = firstAtt
    ? `${firstAtt.attendee_name}${firstAtt.organization_name ? ` (${firstAtt.organization_name})` : ''}`
    : pr.participants ?? null;
  const reqContact = firstAtt?.phone ?? firstAtt?.email ?? null;
  const dtype =
    options?.demand_type && ALLOWED_DEMAND_TYPES.has(options.demand_type)
      ? options.demand_type
      : 'pedido_emenda';
  const urg =
    options?.urgency && ALLOWED_URGENCIES.has(options.urgency) ? options.urgency : 'normal';
  const titleText = (pr.pauta || pr.title || pr.encaminhamento || 'Demanda originada em atendimento presencial').slice(0, 240);

  const { data: dem, error } = await admin
    .from('demands')
    .insert({
      presence_id: pr.id,
      title: titleText,
      requester_name: reqName,
      requester_contact: reqContact,
      description: pr.pauta ?? pr.notes,
      category: pr.sector ?? 'infraestrutura',
      sector: pr.sector ?? 'infraestrutura',
      demand_type: dtype,
      status: pr.encaminhamento ? 'em_andamento' : 'novo',
      priority: urg,
      urgency: urg,
      importance: dtype === 'pedido_emenda' ? 'estrategica' : 'alta',
      notes: pr.encaminhamento ?? null,
      stakeholder_id: pr.stakeholder_id ?? null,
      municipality_id: pr.municipality_id ?? null,
      municipality_ibge: pr.municipality_ibge ?? null,
      created_by: userId,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'DEMAND_FROM_PRESENCE',
    resourceType: 'demands',
    resourceId: dem.id,
    metadata: { presenceId },
  });

  revalidatePath('/presenca');
  revalidatePath('/demandas');
  revalidatePath('/');
  return dem;
}

/**
 * Importa em lote reuniões lidas de uma planilha Excel/CSV da Lista de Presença do Gabinete
 */
export async function importPresenceSpreadsheetAction(
  meetings: Array<{
    date: string;
    pauta?: string;
    encaminhamento?: string;
    attended_by?: string[];
    attendees: AttendeeInput[];
  }>,
) {
  await requireTabAccess('presenca', { isAction: true });
  if (!Array.isArray(meetings) || meetings.length === 0) {
    throw new Error('Nenhuma reunião encontrada na planilha enviada.');
  }
  if (meetings.length > 400) {
    throw new Error('Limite máximo de 400 reuniões por importação.');
  }

  let importedMeetings = 0;
  let importedAttendees = 0;
  for (const m of meetings) {
    const created = await createPresenceRecord({
      location: 'brasilia',
      date: m.date,
      type: 'reuniao',
      pauta: m.pauta,
      encaminhamento: m.encaminhamento,
      attended_by: m.attended_by,
      attendees: m.attendees,
    });
    importedMeetings += 1;
    importedAttendees += created.presence_attendees?.length ?? 0;
  }

  return { importedMeetings, importedAttendees };
}

export async function deletePresenceRecord(id: number) {
  const { userId, email, isAdmin } = await requireTabAccess('presenca', { isAction: true });
  const admin = createAdminClient();

  if (!isAdmin) {
    const { data: record } = await admin
      .from('presence_records')
      .select('created_by')
      .eq('id', id)
      .single();
    if (!record) throw new Error('Registro não encontrado');
    if (record.created_by !== userId) throw new Error('Sem permissão para remover este registro');
  }

  const { error } = await admin.from('presence_records').delete().eq('id', id);
  if (error) throw new Error(error.message);

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'PRESENCE_DELETE',
    resourceType: 'presence_records',
    resourceId: id,
  });

  revalidatePath('/presenca');
  revalidatePath('/demandas');
  revalidatePath('/territorio');
  revalidatePath('/');
}
