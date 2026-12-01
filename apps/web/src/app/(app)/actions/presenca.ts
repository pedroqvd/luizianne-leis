'use server';

import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess, requireAdminAccess, logSecurityAudit } from '@/lib/auth-guard';
import { revalidatePath } from 'next/cache';

const ALLOWED_LOCATIONS = new Set(['brasilia', 'fortaleza', 'interior', 'ceara', 'outro']);
const ALLOWED_RECEPTION_STATUS = new Set(['na_recepcao', 'em_atendimento', 'atendido']);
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
  'application/pdf': 'pdf',
};
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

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

function revalidatePresenceAll() {
  revalidatePath('/presenca');
  revalidatePath('/demandas');
  revalidatePath('/territorio');
  revalidatePath('/');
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
  reception_status?: 'na_recepcao' | 'em_atendimento' | 'atendido';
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
  attachment_urls?: string[];
  attendees?: AttendeeInput[];
  create_demand?: {
    enabled: boolean;
    demand_type?: string;
    urgency?: string;
    estimated_value?: number | null;
    protocol_number?: string;
  };
}

export async function uploadPresencePhoto(formData: FormData): Promise<string> {
  await requireTabAccess('presenca', { isAction: true });

  const file = (formData.get('photo') ?? formData.get('file')) as File | null;
  if (!file) throw new Error('Nenhum arquivo enviado');

  const safeExt = ALLOWED_MIMES[file.type];
  if (!safeExt) {
    throw new Error('Formato inválido. Envie JPG, PNG, WEBP ou PDF.');
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error('O arquivo deve ter no máximo 10 MB.');
  }

  const admin = createAdminClient();
  await admin.storage
    .createBucket('presence-photos', { public: true, fileSizeLimit: MAX_ATTACHMENT_BYTES })
    .catch(() => undefined);

  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${safeExt}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  const { error: uploadError } = await admin.storage
    .from('presence-photos')
    .upload(path, bytes, { upsert: false, contentType: file.type });

  if (uploadError) {
    throw new Error(`Erro ao enviar arquivo: ${uploadError.message}`);
  }

  const { data } = admin.storage.from('presence-photos').getPublicUrl(path);
  return data.publicUrl;
}

async function syncPresenceAttendees(
  admin: ReturnType<typeof createAdminClient>,
  presenceId: number,
  rawAttendees: AttendeeInput[],
  headerMun: { id: number; ibge_code: string; name: string } | null,
  headerStakeholderId: number | null,
  matchMun: (ibge?: string | null, locRaw?: string | null) => { id: number; ibge_code: string; name: string } | null,
) {
  await admin.from('presence_attendees').delete().eq('presence_id', presenceId);

  const inserted: any[] = [];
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
        presence_id: presenceId,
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

    if (paRow) inserted.push(paRow);
  }
  return inserted;
}

export async function createPresenceRecord(data: CreatePresencePayload) {
  const { userId, email } = await requireTabAccess('presenca', { isAction: true });

  if (!ALLOWED_LOCATIONS.has(data.location)) throw new Error('Localidade inválida');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw new Error('Data inválida');

  const safeRecStatus =
    data.reception_status && ALLOWED_RECEPTION_STATUS.has(data.reception_status)
      ? data.reception_status
      : 'atendido';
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
    ? data.attended_by.map((x) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 8)
    : [];

  const safeAttachments = Array.isArray(data.attachment_urls)
    ? data.attachment_urls
        .filter((u) => {
          try {
            const parsed = new URL(u);
            return parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co');
          } catch {
            return false;
          }
        })
        .slice(0, 6)
    : [];

  let safePhotoUrl: string | null = null;
  if (data.photo_url) {
    try {
      const parsed = new URL(data.photo_url);
      if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co')) {
        safePhotoUrl = data.photo_url;
      }
    } catch {
      throw new Error('URL de anexo inválida');
    }
  }

  const admin = createAdminClient();
  const { data: allMuns } = await admin.from('ceara_municipalities').select('id, ibge_code, name');
  const munByIbge = new Map<string, { id: number; ibge_code: string; name: string }>();
  const munByNorm = new Map<string, { id: number; ibge_code: string; name: string }>();
  for (const m of allMuns ?? []) {
    munByIbge.set(m.ibge_code, m);
    munByNorm.set(normalizeTextKey(m.name), m);
  }
  const matchMun = (ibge?: string | null, locRaw?: string | null) => {
    if (ibge && munByIbge.has(ibge)) return munByIbge.get(ibge)!;
    if (locRaw) {
      const nl = normalizeTextKey(locRaw).replace(/\b(CE|CEARA)\b/g, '').trim();
      if (munByNorm.has(nl)) return munByNorm.get(nl)!;
    }
    return null;
  };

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

  const title = safePauta ?? `Atendimento — ${firstContext}`;

  const { data: row, error } = await admin
    .from('presence_records')
    .insert({
      location: data.location,
      reception_status: safeRecStatus,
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
      attachment_urls: safeAttachments,
      created_by: userId,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  const insertedAttendees = await syncPresenceAttendees(
    admin,
    row.id,
    rawAttendees,
    headerMun,
    headerStakeholderId,
    matchMun,
  );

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
    const estVal =
      data.create_demand.estimated_value && Number.isFinite(Number(data.create_demand.estimated_value))
        ? Number(data.create_demand.estimated_value)
        : null;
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
        estimated_value: estVal,
        protocol_number: proto,
        assignee_label: safeAttendedBy[0] ?? null,
        notes: safeEnc,
        stakeholder_id: headerStakeholderId,
        municipality_id: headerMun?.id ?? null,
        municipality_ibge: headerMun?.ibge_code ?? null,
        created_by: userId,
      })
      .select('*')
      .single();
    createdDemand = demRow;

    if (demRow && safeEnc) {
      await admin.from('demand_updates').insert({
        demand_id: demRow.id,
        author_id: userId,
        author_name: safeAttendedBy[0] ?? email ?? 'Gabinete',
        body: safeEnc,
        is_confidential: false,
      });
    }
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'PRESENCE_CREATE',
    resourceType: 'presence_records',
    resourceId: row.id,
    metadata: { location: data.location, date: data.date, attendees: rawAttendees.length },
  });

  revalidatePresenceAll();
  return { ...row, presence_attendees: insertedAttendees, linked_demand: createdDemand };
}

/**
 * Edita integralmente qualquer Reunião/Presença existente (incluindo fila da recepção e importadas!)
 */
export async function updatePresenceRecord(
  id: number,
  data: Partial<CreatePresencePayload>,
) {
  const { userId, email } = await requireTabAccess('presenca', { isAction: true });
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from('presence_records')
    .select('*')
    .eq('id', id)
    .single();
  if (!existing) throw new Error('Reunião não encontrada.');

  const { data: allMuns } = await admin.from('ceara_municipalities').select('id, ibge_code, name');
  const munByIbge = new Map<string, { id: number; ibge_code: string; name: string }>();
  const munByNorm = new Map<string, { id: number; ibge_code: string; name: string }>();
  for (const m of allMuns ?? []) {
    munByIbge.set(m.ibge_code, m);
    munByNorm.set(normalizeTextKey(m.name), m);
  }
  const matchMun = (ibge?: string | null, locRaw?: string | null) => {
    if (ibge && munByIbge.has(ibge)) return munByIbge.get(ibge)!;
    if (locRaw) {
      const nl = normalizeTextKey(locRaw).replace(/\b(CE|CEARA)\b/g, '').trim();
      if (munByNorm.has(nl)) return munByNorm.get(nl)!;
    }
    return null;
  };

  const patch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (data.location && ALLOWED_LOCATIONS.has(data.location)) patch.location = data.location;
  if (data.reception_status && ALLOWED_RECEPTION_STATUS.has(data.reception_status)) {
    patch.reception_status = data.reception_status;
  }
  if (data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    patch.date = data.date;
    patch.date_is_approx = false;
  }
  if (data.pauta !== undefined) {
    patch.pauta = data.pauta ? String(data.pauta).trim().slice(0, 2000) : null;
    if (patch.pauta) patch.title = patch.pauta;
  }
  if (data.encaminhamento !== undefined) {
    patch.encaminhamento = data.encaminhamento
      ? String(data.encaminhamento).trim().slice(0, 2000)
      : null;
  }
  if (data.attended_by !== undefined) {
    patch.attended_by = data.attended_by
      .map((x) => String(x).trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8);
  }
  if (data.sector && ALLOWED_SECTORS.has(data.sector)) {
    patch.sector = data.sector;
  }
  if (data.municipality_ibge !== undefined) {
    const mun = matchMun(data.municipality_ibge, null);
    patch.municipality_id = mun?.id ?? null;
    patch.municipality_ibge = mun?.ibge_code ?? null;
  }
  if (data.stakeholder_id !== undefined) {
    patch.stakeholder_id = data.stakeholder_id || null;
  }
  if (data.photo_url !== undefined) {
    patch.photo_url = data.photo_url || null;
  }
  if (data.attachment_urls !== undefined) {
    patch.attachment_urls = data.attachment_urls.slice(0, 6);
  }

  const { data: updated, error } = await admin
    .from('presence_records')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  if (data.attendees !== undefined) {
    const validAtts = data.attendees.filter((a) => a.attendee_name?.trim());
    if (validAtts.length > 0) {
      const headerMun = updated.municipality_ibge
        ? matchMun(updated.municipality_ibge, null)
        : null;
      await syncPresenceAttendees(
        admin,
        id,
        validAtts,
        headerMun,
        updated.stakeholder_id ?? null,
        matchMun,
      );
      await admin
        .from('presence_records')
        .update({
          attendees_count: validAtts.length,
          participants: validAtts
            .map(
              (a) =>
                `${a.attendee_name.trim()}${a.organization_name?.trim() ? ` (${a.organization_name.trim()})` : ''}`,
            )
            .join(', '),
        })
        .eq('id', id);
    }
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'PRESENCE_UPDATE',
    resourceType: 'presence_records',
    resourceId: id,
  });

  revalidatePresenceAll();
  return updated;
}

/**
 * Desmembra ou cria Demanda(s) a partir de uma Presença (1 Presença -> N Demandas!)
 */
export async function createDemandFromPresence(
  presenceId: number,
  options?: {
    title?: string;
    demand_type?: string;
    sector?: string;
    urgency?: string;
    estimated_value?: number | null;
    protocol_number?: string;
  },
) {
  const { userId, email } = await requireTabAccess('presenca', { isAction: true });
  const admin = createAdminClient();

  const { data: pr } = await admin
    .from('presence_records')
    .select('*')
    .eq('id', presenceId)
    .single();
  if (!pr) throw new Error('Registro de presença não encontrado');

  const { data: atts } = await admin
    .from('presence_attendees')
    .select('*')
    .eq('presence_id', presenceId)
    .order('position_order')
    .limit(1);

  const firstAtt = (atts ?? [])[0];
  const reqName = firstAtt
    ? `${firstAtt.attendee_name}${firstAtt.organization_name ? ` (${firstAtt.organization_name})` : ''}`
    : pr.participants ?? null;
  const reqContact = firstAtt?.phone ?? firstAtt?.email ?? null;
  const dtype =
    options?.demand_type && ALLOWED_DEMAND_TYPES.has(options.demand_type)
      ? options.demand_type
      : 'pedido_emenda';
  const sec =
    options?.sector && ALLOWED_SECTORS.has(options.sector)
      ? options.sector
      : pr.sector ?? 'infraestrutura';
  const urg =
    options?.urgency && ALLOWED_URGENCIES.has(options.urgency) ? options.urgency : 'normal';
  const titleText = (
    options?.title?.trim() ||
    pr.pauta ||
    pr.title ||
    pr.encaminhamento ||
    'Demanda originada em atendimento presencial'
  ).slice(0, 240);

  const { data: dem, error } = await admin
    .from('demands')
    .insert({
      presence_id: pr.id,
      title: titleText,
      requester_name: reqName,
      requester_contact: reqContact,
      description: pr.pauta ?? pr.notes,
      category: sec,
      sector: sec,
      demand_type: dtype,
      status: pr.encaminhamento ? 'em_andamento' : 'novo',
      priority: urg,
      urgency: urg,
      importance: dtype === 'pedido_emenda' ? 'estrategica' : 'alta',
      estimated_value: options?.estimated_value ?? null,
      protocol_number: options?.protocol_number?.trim() || null,
      assignee_label: pr.attended_by?.[0] ?? null,
      notes: pr.encaminhamento ?? null,
      stakeholder_id: pr.stakeholder_id ?? null,
      municipality_id: pr.municipality_id ?? null,
      municipality_ibge: pr.municipality_ibge ?? null,
      created_by: userId,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  if (pr.encaminhamento) {
    await admin.from('demand_updates').insert({
      demand_id: dem.id,
      author_id: userId,
      author_name: pr.attended_by?.[0] ?? email ?? 'Gabinete',
      body: pr.encaminhamento,
      is_confidential: false,
    });
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'DEMAND_FROM_PRESENCE',
    resourceType: 'demands',
    resourceId: dem.id,
    metadata: { presenceId },
  });

  revalidatePresenceAll();
  return dem;
}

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
    if (record.created_by && record.created_by !== userId) {
      throw new Error('Sem permissão para remover este registro');
    }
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

  revalidatePresenceAll();
}

/**
 * S3 — Auto Check-in na Recepção (/recepcao) protegido por PIN diário com comparação constante!
 * Nenhum dado interno é retornado ao visitante — apenas grava na fila 'na_recepcao'.
 */
export async function updateReceptionPinAction(newPin: string) {
  const { userId, email, admin } = await requireAdminAccess({ isAction: true });
  const clean = String(newPin ?? '').trim();
  if (!/^\d{4,8}$/.test(clean)) {
    throw new Error('O PIN da recepção deve conter de 4 a 8 números.');
  }
  await admin
    .from('cabinet_settings')
    .upsert({ key: 'reception_pin', value: clean, updated_at: new Date().toISOString() });

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'RECEPTION_PIN_UPDATE',
    resourceType: 'cabinet_settings',
    resourceId: 'reception_pin',
  });
  revalidatePath('/presenca');
  return { ok: true };
}

export async function submitReceptionCheckinAction(payload: {
  pin: string;
  location: 'brasilia' | 'fortaleza';
  pauta?: string;
  attendees: Array<{
    attendee_name: string;
    organization_name?: string;
    role_title?: string;
    phone?: string;
    locality_raw?: string;
    social_handle?: string;
  }>;
}) {
  const admin = createAdminClient();
  const { data: pinRow } = await admin
    .from('cabinet_settings')
    .select('value')
    .eq('key', 'reception_pin')
    .maybeSingle();

  const expectedPin = pinRow?.value ?? '1800';
  const providedPin = String(payload.pin ?? '').trim();

  const bufA = Buffer.from(expectedPin);
  const bufB = Buffer.from(providedPin);
  const pinValid = bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
  if (!pinValid) {
    throw new Error('PIN da recepção inválido. Confirme o código na recepção do gabinete.');
  }

  const validAtts = (payload.attendees ?? []).filter((a) => a.attendee_name?.trim());
  if (validAtts.length === 0) {
    throw new Error('Informe seu nome completo.');
  }

  const loc = payload.location === 'fortaleza' ? 'fortaleza' : 'brasilia';
  const today = new Date().toISOString().slice(0, 10);
  const pauta = payload.pauta ? String(payload.pauta).trim().slice(0, 500) : null;

  const { data: allMuns } = await admin.from('ceara_municipalities').select('id, ibge_code, name');
  const munByNorm = new Map<string, { id: number; ibge_code: string; name: string }>();
  for (const m of allMuns ?? []) {
    munByNorm.set(normalizeTextKey(m.name), m);
  }
  const matchMun = (_ibge?: string | null, locRaw?: string | null) => {
    if (!locRaw) return null;
    const nl = normalizeTextKey(locRaw).replace(/\b(CE|CEARA)\b/g, '').trim();
    return munByNorm.get(nl) ?? null;
  };

  const headerMun = validAtts.map((a) => matchMun(null, a.locality_raw)).find(Boolean) ?? null;
  const firstCtx =
    validAtts[0].organization_name?.trim() ||
    headerMun?.name ||
    validAtts[0].attendee_name.trim();

  const { data: row, error } = await admin
    .from('presence_records')
    .insert({
      location: loc,
      reception_status: 'na_recepcao',
      date: today,
      type: 'reuniao',
      title: pauta ?? `Recepção — ${firstCtx}`,
      pauta,
      attendees_count: validAtts.length,
      participants: validAtts.map((a) => a.attendee_name.trim()).join(', '),
      municipality_id: headerMun?.id ?? null,
      municipality_ibge: headerMun?.ibge_code ?? null,
    })
    .select('id')
    .single();
  if (error) throw new Error('Não foi possível registrar entrada. Avise a recepção.');

  await syncPresenceAttendees(admin, row.id, validAtts, headerMun, null, matchMun);
  revalidatePresenceAll();
  return { ok: true };
}
