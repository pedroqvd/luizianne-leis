'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess, logSecurityAudit } from '@/lib/auth-guard';
import { revalidatePath } from 'next/cache';

const ALLOWED_STAGES = new Set([
  'aguardando_plano',
  'em_licitacao',
  'em_execucao',
  'entregue_inaugurado',
  'travado_pendencia',
]);
const ALLOWED_MODALIDADES = new Set(['individual', 'bancada', 'comissao', 'pix']);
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

export interface EmendaTrackingInput {
  emenda_id: number;
  codigo_emenda?: string | null;
  stakeholder_id?: number | null;
  real_municipality_ibge?: string | null;
  sector?: string | null;
  modalidade?: string | null;
  origin_demand_id?: number | null;
  execution_stage: string;
  bottleneck_reason?: string | null;
  delivery_description?: string | null;
  delivered_at?: string | null;
  evidence_urls?: string[];
  tracking_notes?: string | null;
  confidential_notes?: string | null;
}

export async function uploadEmendaEvidenceAction(formData: FormData): Promise<string> {
  await requireTabAccess('emendas', { isAction: true });
  const file = formData.get('file') as File | null;
  if (!file) throw new Error('Nenhum arquivo enviado.');

  const ext = ALLOWED_MIMES[file.type];
  if (!ext) throw new Error('Formato inválido. Use PDF, JPG, PNG ou WEBP.');
  if (file.size > MAX_BYTES) throw new Error('Arquivo excede 10 MB.');

  const admin = createAdminClient();
  await admin.storage
    .createBucket('emenda-evidences', { public: true, fileSizeLimit: MAX_BYTES })
    .catch(() => undefined);

  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const { error } = await admin.storage
    .from('emenda-evidences')
    .upload(path, bytes, { upsert: false, contentType: file.type });
  if (error) throw new Error(`Falha ao enviar arquivo: ${error.message}`);

  const { data } = admin.storage.from('emenda-evidences').getPublicUrl(path);
  return data.publicUrl;
}

export async function upsertEmendaTrackingAction(input: EmendaTrackingInput) {
  const { userId, email } = await requireTabAccess('emendas', { isAction: true });
  if (!input.emenda_id || !Number.isInteger(Number(input.emenda_id))) {
    throw new Error('Emenda inválida.');
  }
  const stage = ALLOWED_STAGES.has(input.execution_stage)
    ? input.execution_stage
    : 'aguardando_plano';

  const admin = createAdminClient();

  let realMun: { id: number; ibge_code: string; name: string } | null = null;
  if (input.real_municipality_ibge) {
    const { data } = await admin
      .from('ceara_municipalities')
      .select('id, ibge_code, name')
      .eq('ibge_code', input.real_municipality_ibge)
      .maybeSingle();
    realMun = data ?? null;
  } else if (input.stakeholder_id) {
    const { data: stk } = await admin
      .from('stakeholders')
      .select('municipality_id, municipality_ibge, municipality_name')
      .eq('id', input.stakeholder_id)
      .maybeSingle();
    if (stk?.municipality_id) {
      realMun = {
        id: stk.municipality_id,
        ibge_code: stk.municipality_ibge ?? '',
        name: stk.municipality_name ?? '',
      };
    }
  }

  const rowPayload = {
    emenda_id: Number(input.emenda_id),
    codigo_emenda: input.codigo_emenda?.trim() || null,
    stakeholder_id: input.stakeholder_id ? Number(input.stakeholder_id) : null,
    real_municipality_id: realMun?.id ?? null,
    real_municipality_ibge: realMun?.ibge_code || null,
    real_municipality_name: realMun?.name || null,
    sector: input.sector && ALLOWED_SECTORS.has(input.sector) ? input.sector : null,
    modalidade:
      input.modalidade && ALLOWED_MODALIDADES.has(input.modalidade) ? input.modalidade : null,
    origin_demand_id: input.origin_demand_id ? Number(input.origin_demand_id) : null,
    execution_stage: stage,
    bottleneck_reason: input.bottleneck_reason?.trim().slice(0, 1000) || null,
    delivery_description: input.delivery_description?.trim().slice(0, 2000) || null,
    delivered_at: input.delivered_at ? input.delivered_at.slice(0, 10) : null,
    evidence_urls: (input.evidence_urls ?? []).slice(0, 8),
    tracking_notes: input.tracking_notes?.trim().slice(0, 2000) || null,
    confidential_notes: input.confidential_notes?.trim().slice(0, 2000) || null,
    updated_by: userId,
    updated_at: new Date().toISOString(),
  };

  const { data: saved, error } = await admin
    .from('emenda_tracking')
    .upsert(rowPayload, { onConflict: 'emenda_id' })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  // Se vinculou demanda de origem, amarra também em demands.emenda_id
  if (rowPayload.origin_demand_id) {
    await admin
      .from('demands')
      .update({ emenda_id: rowPayload.emenda_id })
      .eq('id', rowPayload.origin_demand_id);
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'EMENDA_TRACKING_UPSERT',
    resourceType: 'emenda_tracking',
    resourceId: rowPayload.emenda_id,
    metadata: { stage, stakeholder_id: rowPayload.stakeholder_id },
  });

  revalidatePath('/emendas');
  revalidatePath('/territorio');
  revalidatePath('/demandas');
  revalidatePath('/');
  return saved;
}
