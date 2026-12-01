'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess, logSecurityAudit } from '@/lib/auth-guard';
import { revalidatePath } from 'next/cache';

const ALLOWED_TYPES = new Set([
  'prefeitura',
  'instituicao_publica',
  'osc_movimento',
  'lideranca',
]);
const ALLOWED_REL_STATUS = new Set([
  'aliado_prioritario',
  'base_elmano_luizianne',
  'parceiro_estrategico',
  'parceiro_institucional',
  'em_articulacao',
  'institucional',
  'oposicao',
]);

export interface StakeholderInput {
  id?: number;
  type: 'instituicao_publica' | 'osc_movimento' | 'lideranca' | 'prefeitura';
  sub_type?: string;
  name: string;
  short_name?: string;
  leader_name?: string;
  leader_role?: string;
  party?: string;
  relationship_status?: string;
  municipality_ibge?: string;
  phone?: string;
  email?: string;
  public_notes?: string;
  confidential_notes?: string;
}

export async function saveStakeholderAction(input: StakeholderInput) {
  const { userId, email } = await requireTabAccess('territorio', { isAction: true });
  const cleanName = String(input.name ?? '').trim().slice(0, 200);
  if (!cleanName) throw new Error('Informe o nome da instituição ou liderança.');

  const safeType = ALLOWED_TYPES.has(input.type) ? input.type : 'instituicao_publica';
  const safeRel =
    input.relationship_status && ALLOWED_REL_STATUS.has(input.relationship_status)
      ? input.relationship_status
      : 'parceiro_institucional';

  const admin = createAdminClient();

  let mun: { id: number; ibge_code: string; name: string; macro_region: string } | null = null;
  if (input.municipality_ibge) {
    const { data } = await admin
      .from('ceara_municipalities')
      .select('id, ibge_code, name, macro_region')
      .eq('ibge_code', input.municipality_ibge)
      .maybeSingle();
    mun = data ?? null;
  }

  const payload: Record<string, any> = {
    type: safeType,
    sub_type: input.sub_type?.trim().slice(0, 80) || null,
    name: cleanName,
    short_name: input.short_name?.trim().slice(0, 80) || cleanName.slice(0, 48),
    leader_name: input.leader_name?.trim().slice(0, 140) || null,
    leader_role: input.leader_role?.trim().slice(0, 100) || null,
    party: input.party?.trim().slice(0, 30) || null,
    relationship_status: safeRel,
    municipality_id: mun?.id ?? null,
    municipality_ibge: mun?.ibge_code ?? null,
    municipality_name: mun?.name ?? null,
    macro_region: mun?.macro_region ?? null,
    phone: input.phone?.trim().slice(0, 60) || null,
    whatsapp: input.phone?.trim().slice(0, 60) || null,
    email: input.email?.trim().slice(0, 120) || null,
    public_notes: input.public_notes?.trim().slice(0, 3000) || null,
    confidential_notes: input.confidential_notes?.trim().slice(0, 3000) || null,
    updated_at: new Date().toISOString(),
  };

  let row: any;
  if (input.id) {
    const { data, error } = await admin
      .from('stakeholders')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    row = data;
  } else {
    const slugBase = cleanName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    payload.stakeholder_slug = `${safeType.slice(0, 4)}-${slugBase}-${Date.now().toString(36).slice(-4)}`;
    payload.created_by = userId;

    const { data, error } = await admin
      .from('stakeholders')
      .insert(payload)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    row = data;
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: input.id ? 'STAKEHOLDER_UPDATE' : 'STAKEHOLDER_CREATE',
    resourceType: 'stakeholders',
    resourceId: row.id,
  });

  revalidatePath('/territorio');
  revalidatePath('/demandas');
  revalidatePath('/presenca');
  revalidatePath('/');
  return row;
}
