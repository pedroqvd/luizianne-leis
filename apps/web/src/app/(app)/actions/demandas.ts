'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess, logSecurityAudit } from '@/lib/auth-guard';
import { revalidatePath } from 'next/cache';

const ALLOWED_STATUSES = new Set([
  'novo',
  'em_analise',
  'em_andamento',
  'aguardando',
  'encaminhada',
  'atendida',
  'resolvido',
  'arquivada',
  'arquivado',
]);
const ALLOWED_PRIORITIES = new Set(['baixa', 'normal', 'alta', 'urgente']);
const ALLOWED_IMPORTANCE = new Set(['estrategica', 'alta', 'media', 'rotina']);
const ALLOWED_DEMAND_TYPES = new Set([
  'pedido_emenda',
  'apoio_lei',
  'edital_ministerio',
  'audiencia_agenda',
  'oficio_indicacao',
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

const ALLOWED_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};
const MAX_BYTES = 10 * 1024 * 1024;

export interface DemandaInput {
  title: string;
  requester_name?: string;
  requester_contact?: string;
  description?: string;
  category: string;
  sector?: string;
  demand_type?: string;
  status: string;
  priority: string;
  urgency?: string;
  importance?: string;
  estimated_value?: number | null;
  target_ministry?: string | null;
  protocol_number?: string | null;
  assignee_label?: string | null;
  assigned_to?: string | null;
  due_date?: string | null;
  stakeholder_id?: number | null;
  municipality_ibge?: string | null;
  emenda_id?: number | null;
  proposition_id?: number | null;
  senado_materia_id?: number | null;
  notes?: string;
  confidential_notes?: string | null;
  attachment_urls?: string[];
}

function revalidateDemandsAll() {
  revalidatePath('/demandas');
  revalidatePath('/presenca');
  revalidatePath('/territorio');
  revalidatePath('/');
}

async function resolveMunIdByIbge(
  admin: ReturnType<typeof createAdminClient>,
  ibge?: string | null,
): Promise<{ id: number; ibge_code: string } | null> {
  if (!ibge) return null;
  const { data } = await admin
    .from('ceara_municipalities')
    .select('id, ibge_code')
    .eq('ibge_code', ibge)
    .maybeSingle();
  return data ?? null;
}

function sanitizeDemandaFields(data: Partial<DemandaInput>, isCreate: boolean) {
  const out: Record<string, any> = {};

  if (data.title !== undefined) {
    const t = String(data.title).trim().slice(0, 300);
    if (!t) throw new Error('O título da demanda é obrigatório');
    out.title = t;
  } else if (isCreate) {
    throw new Error('O título da demanda é obrigatório');
  }

  if (data.requester_name !== undefined) {
    out.requester_name = data.requester_name
      ? String(data.requester_name).trim().slice(0, 200)
      : null;
  }
  if (data.requester_contact !== undefined) {
    out.requester_contact = data.requester_contact
      ? String(data.requester_contact).trim().slice(0, 200)
      : null;
  }
  if (data.description !== undefined) {
    out.description = data.description ? String(data.description).trim().slice(0, 4000) : null;
  }
  if (data.category !== undefined) {
    out.category = String(data.category).trim().slice(0, 60) || 'geral';
  } else if (isCreate) {
    out.category = 'infraestrutura';
  }
  if (data.sector !== undefined) {
    out.sector = ALLOWED_SECTORS.has(data.sector) ? data.sector : 'infraestrutura';
    out.category = out.sector;
  }
  if (data.demand_type !== undefined) {
    out.demand_type = ALLOWED_DEMAND_TYPES.has(data.demand_type)
      ? data.demand_type
      : 'pedido_emenda';
  }
  if (data.status !== undefined) {
    if (!ALLOWED_STATUSES.has(data.status)) throw new Error('Status de demanda inválido');
    out.status = data.status;
  } else if (isCreate) {
    out.status = 'novo';
  }
  if (data.priority !== undefined) {
    if (!ALLOWED_PRIORITIES.has(data.priority)) throw new Error('Prioridade inválida');
    out.priority = data.priority;
    out.urgency = data.priority;
  } else if (isCreate) {
    out.priority = 'normal';
    out.urgency = 'normal';
  }
  if (data.urgency !== undefined && ALLOWED_PRIORITIES.has(data.urgency)) {
    out.urgency = data.urgency;
    out.priority = data.urgency;
  }
  if (data.importance !== undefined && ALLOWED_IMPORTANCE.has(data.importance)) {
    out.importance = data.importance;
  }
  if (data.estimated_value !== undefined) {
    const n = Number(data.estimated_value);
    out.estimated_value =
      data.estimated_value !== null && data.estimated_value !== ('' as any) && Number.isFinite(n) && n >= 0
        ? n
        : null;
  }
  if (data.target_ministry !== undefined) {
    out.target_ministry = data.target_ministry
      ? String(data.target_ministry).trim().slice(0, 140)
      : null;
  }
  if (data.protocol_number !== undefined) {
    out.protocol_number = data.protocol_number
      ? String(data.protocol_number).trim().slice(0, 80)
      : null;
  }
  if (data.assignee_label !== undefined) {
    out.assignee_label = data.assignee_label
      ? String(data.assignee_label).trim().slice(0, 80)
      : null;
  }
  if (data.assigned_to !== undefined) {
    out.assigned_to = data.assigned_to ? String(data.assigned_to).trim() : null;
  }
  if (data.due_date !== undefined) {
    out.due_date = data.due_date ? String(data.due_date).slice(0, 10) : null;
  }
  if (data.stakeholder_id !== undefined) {
    out.stakeholder_id = data.stakeholder_id ? Number(data.stakeholder_id) : null;
  }
  if (data.emenda_id !== undefined) {
    out.emenda_id = data.emenda_id ? Number(data.emenda_id) : null;
  }
  if (data.proposition_id !== undefined) {
    out.proposition_id = data.proposition_id ? Number(data.proposition_id) : null;
  }
  if (data.senado_materia_id !== undefined) {
    out.senado_materia_id = data.senado_materia_id ? Number(data.senado_materia_id) : null;
  }
  if (data.notes !== undefined) {
    out.notes = data.notes ? String(data.notes).trim().slice(0, 4000) : null;
  }
  if (data.confidential_notes !== undefined) {
    out.confidential_notes = data.confidential_notes
      ? String(data.confidential_notes).trim().slice(0, 4000)
      : null;
  }
  if (data.attachment_urls !== undefined) {
    out.attachment_urls = data.attachment_urls.slice(0, 8);
  }

  out.updated_at = new Date().toISOString();
  return out;
}

export async function uploadDemandAttachmentAction(formData: FormData): Promise<string> {
  await requireTabAccess('demandas', { isAction: true });
  const file = formData.get('file') as File | null;
  if (!file) throw new Error('Nenhum arquivo selecionado.');

  const ext = ALLOWED_MIMES[file.type];
  if (!ext) throw new Error('Formato inválido. Use PDF, JPG, PNG ou WEBP.');
  if (file.size > MAX_BYTES) throw new Error('Arquivo excede 10 MB.');

  const admin = createAdminClient();
  await admin.storage
    .createBucket('demand-attachments', { public: true, fileSizeLimit: MAX_BYTES })
    .catch(() => undefined);

  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const { error } = await admin.storage
    .from('demand-attachments')
    .upload(path, bytes, { upsert: false, contentType: file.type });
  if (error) throw new Error(`Falha no envio: ${error.message}`);

  const { data } = admin.storage.from('demand-attachments').getPublicUrl(path);
  return data.publicUrl;
}

export async function addDemandUpdateAction(
  demandId: number,
  input: { body: string; is_confidential?: boolean; attachment_url?: string | null },
) {
  const { userId, email } = await requireTabAccess('demandas', { isAction: true });
  const cleanBody = String(input.body ?? '').trim().slice(0, 4000);
  if (!cleanBody) throw new Error('Escreva o despacho/andamento.');

  const admin = createAdminClient();
  const { data: me } = await admin
    .from('app_users')
    .select('name')
    .eq('id', userId)
    .maybeSingle();

  const authorName = me?.name || email?.split('@')[0] || 'Gabinete';
  const isConf = Boolean(input.is_confidential);

  const { data: upd, error } = await admin
    .from('demand_updates')
    .insert({
      demand_id: demandId,
      author_id: userId,
      author_name: authorName,
      body: cleanBody,
      is_confidential: isConf,
      attachment_url: input.attachment_url || null,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  if (!isConf) {
    await admin
      .from('demands')
      .update({ notes: cleanBody, updated_at: new Date().toISOString() })
      .eq('id', demandId);
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'DEMANDA_ADD_UPDATE',
    resourceType: 'demand_updates',
    resourceId: upd.id,
    metadata: { demandId, is_confidential: isConf },
  });

  revalidateDemandsAll();
  return upd;
}

export async function updateDemanda(id: number, data: Partial<DemandaInput>) {
  const { userId, email } = await requireTabAccess('demandas', { isAction: true });
  const admin = createAdminClient();

  const payload = sanitizeDemandaFields(data, false);
  if (data.municipality_ibge !== undefined) {
    const mun = await resolveMunIdByIbge(admin, data.municipality_ibge);
    payload.municipality_id = mun?.id ?? null;
    payload.municipality_ibge = mun?.ibge_code ?? null;
  }

  const { data: row, error } = await admin
    .from('demands')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'DEMANDA_UPDATE',
    resourceType: 'demands',
    resourceId: id,
    metadata: { fields: Object.keys(payload) },
  });

  revalidateDemandsAll();
  return row;
}

export async function deleteDemanda(id: number) {
  const { userId, email, isAdmin } = await requireTabAccess('demandas', { isAction: true });
  const admin = createAdminClient();

  if (!isAdmin) {
    const { data: d } = await admin.from('demands').select('created_by').eq('id', id).single();
    if (d?.created_by && d.created_by !== userId) {
      throw new Error('Apenas o criador ou um administrador pode excluir esta demanda.');
    }
  }

  const { error } = await admin.from('demands').delete().eq('id', id);
  if (error) throw new Error(error.message);

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'DEMANDA_DELETE',
    resourceType: 'demands',
    resourceId: id,
  });

  revalidateDemandsAll();
}

export async function createDemandaAndReturn(data: DemandaInput) {
  const { userId, email } = await requireTabAccess('demandas', { isAction: true });
  const admin = createAdminClient();

  const payload = sanitizeDemandaFields(data, true);
  if (data.municipality_ibge) {
    const mun = await resolveMunIdByIbge(admin, data.municipality_ibge);
    payload.municipality_id = mun?.id ?? null;
    payload.municipality_ibge = mun?.ibge_code ?? null;
  }

  const { data: row, error } = await admin
    .from('demands')
    .insert({ ...payload, created_by: userId })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  if (payload.notes) {
    await admin.from('demand_updates').insert({
      demand_id: row.id,
      author_id: userId,
      author_name: payload.assignee_label || email?.split('@')[0] || 'Gabinete',
      body: payload.notes,
      is_confidential: false,
    });
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'DEMANDA_CREATE',
    resourceType: 'demands',
    resourceId: row.id,
    metadata: { title: payload.title, sector: payload.sector },
  });

  revalidateDemandsAll();
  return row;
}

export async function updateDemandaStatus(id: number, status: string) {
  await updateDemanda(id, { status });
}
