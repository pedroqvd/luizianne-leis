'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess, logSecurityAudit } from '@/lib/auth-guard';
import {
  normalizeProtectedAttachmentList,
  uploadProtectedFile,
} from '@/lib/storage-security';
import { revalidatePath } from 'next/cache';

const ALLOWED_STAGES = new Set([
  'indicada',
  'no_estado_aguardando_repasse',
  'aguardando_plano',
  'em_licitacao',
  'em_execucao',
  'entregue_inaugurado',
  'travado_pendencia',
]);

const ALLOWED_MODALIDADES = new Set(['individual', 'bancada', 'comissao', 'pix']);

const ALLOWED_AUTORIA = new Set([
  'individual_luizianne',
  'bancada_apoiada_luizianne',
  'comissao_apoiada_luizianne',
  'articulacao_apoiada_luizianne',
]);

const ALLOWED_ROTAS = new Set([
  'a_definir',
  'direto_municipio',
  'direto_entidade',
  'via_governo_estado',
  'pix_transferencia_especial',
  'execucao_federal_direta',
]);

const ALLOWED_DEST_KINDS = new Set([
  'repasse_municipio',
  'repasse_entidade',
  'obra_estadual_no_municipio',
  'ficou_governo_estado_uso_estadual',
  'ficou_governo_estado_pendente',
]);

const ALLOWED_ENTITY_TYPES = new Set([
  'prefeitura',
  'fundo_municipal',
  'hospital_santa_casa',
  'osc_associacao',
  'universidade_ifce',
  'sindicato_cooperativa',
  'secretaria_estadual',
  'orgao_federal',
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

export interface EmendaAllocationInput {
  tipo_destinacao: string;
  municipality_ibge?: string | null;
  stakeholder_id?: number | null;
  entidade_nome?: string | null;
  entidade_cnpj?: string | null;
  entidade_tipo?: string | null;
  objeto_especifico?: string | null;
  sector?: string | null;
  valor_indicado?: number | null;
  valor_empenhado?: number | null;
  valor_repassado_pago?: number | null;
  data_repasse?: string | null;
  documento_repasse?: string | null;
  execution_stage?: string | null;
  bottleneck_reason?: string | null;
  delivery_description?: string | null;
  delivered_at?: string | null;
  origin_demand_id?: number | null;
}

export interface EmendaTrackingInput {
  emenda_id: number;
  codigo_emenda?: string | null;
  autoria_vinculo?: string | null;
  valor_cota_luizianne?: number | null;
  objeto_titulo?: string | null;
  objeto_detalhado?: string | null;
  rota_recurso?: string | null;
  orgao_estadual?: string | null;
  instrumento_estadual?: string | null;
  valor_recebido_estado?: number | null;
  numero_oficio_indicacao?: string | null;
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
  allocations?: EmendaAllocationInput[];
  manual_financials?: {
    ano?: number;
    codigo_emenda?: string | null;
    numero_emenda?: string | null;
    orgao_orcamentario?: string | null;
    valor_dotacao?: number | null;
    valor_empenhado?: number | null;
    valor_pago?: number | null;
  };
}

export interface CreateManualEmendaInput {
  ano: number;
  codigo_emenda?: string | null;
  numero_emenda?: string | null;
  numero_oficio_indicacao?: string | null;
  autoria_vinculo: string;
  modalidade: string;
  sector?: string | null;
  orgao_orcamentario?: string | null;
  objeto_titulo: string;
  objeto_detalhado?: string | null;
  rota_recurso: string;
  orgao_estadual?: string | null;
  instrumento_estadual?: string | null;
  valor_cota_luizianne: number;
  valor_dotacao_global?: number | null;
  valor_empenhado?: number | null;
  valor_pago?: number | null;
  execution_stage?: string | null;
  allocations?: EmendaAllocationInput[];
}

function cleanMoney(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : null;
}

function revalidateEmendasAll() {
  revalidatePath('/emendas');
  revalidatePath('/territorio');
  revalidatePath('/demandas');
  revalidatePath('/');
}

export async function uploadEmendaEvidenceAction(formData: FormData): Promise<string> {
  await requireTabAccess('emendas', { isAction: true });
  const file = formData.get('file') as File | null;
  if (!file) throw new Error('Nenhum arquivo enviado.');
  return uploadProtectedFile('emenda-evidences', file);
}

/**
 * Cria rapidamente uma nova Instituição / Entidade (Hospital, OSC, Campus, Secretaria, etc.)
 * direto de dentro do Dossiê de Emendas para vinculação imediata.
 */
export async function createQuickEntityAction(input: {
  name: string;
  short_name?: string | null;
  entity_kind: string;
  cnpj?: string | null;
  municipality_ibge?: string | null;
}) {
  const { userId, email } = await requireTabAccess('emendas', { isAction: true });
  const cleanName = String(input.name ?? '').trim().slice(0, 200);
  if (cleanName.length < 3) {
    throw new Error('Informe o nome completo da Instituição/Entidade.');
  }

  const admin = createAdminClient();
  let mun: { id: number; ibge_code: string; name: string } | null = null;
  if (input.municipality_ibge) {
    const { data } = await admin
      .from('ceara_municipalities')
      .select('id, ibge_code, name')
      .eq('ibge_code', input.municipality_ibge)
      .maybeSingle();
    mun = data ?? null;
  }

  const kind = input.entity_kind || 'osc_associacao';
  const stkType =
    kind === 'prefeitura' || kind === 'fundo_municipal'
      ? 'prefeitura'
      : kind === 'osc_associacao' || kind === 'sindicato_cooperativa'
        ? 'osc_movimento'
        : 'instituicao_publica';

  const slugBase = cleanName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  const slug = `${slugBase}-${Date.now().toString(36).slice(-5)}`;
  const cleanCnpj = input.cnpj ? String(input.cnpj).replace(/[^\d./-]/g, '').slice(0, 20) : null;

  const { data: created, error } = await admin
    .from('stakeholders')
    .insert({
      stakeholder_slug: slug,
      type: stkType,
      sub_type: kind,
      name: cleanName,
      short_name: input.short_name?.trim().slice(0, 80) || null,
      cnpj: cleanCnpj,
      municipality_id: mun?.id ?? null,
      municipality_ibge: mun?.ibge_code ?? null,
      municipality_name: mun?.name ?? null,
      active: true,
      created_by: userId,
    })
    .select('id, name, short_name, type, sub_type, cnpj, municipality_ibge')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Falha ao cadastrar entidade.');
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'STAKEHOLDER_QUICK_CREATE',
    resourceType: 'stakeholders',
    resourceId: created.id,
    metadata: { name: cleanName, sub_type: kind, municipality: mun?.name ?? null },
  });

  revalidateEmendasAll();
  return created;
}

/**
 * Cadastra uma nova Emenda / Indicação originada ou apoiada pela Senadora Luizianne Lins
 * (Individual, Cota de Bancada, Cota de Comissão ou PIX), inclusive antes da publicação na CGU.
 */
export async function createManualEmendaAction(input: CreateManualEmendaInput) {
  const { userId, email } = await requireTabAccess('emendas', { isAction: true });

  const ano = Number(input.ano) || new Date().getFullYear();
  if (ano < 2015 || ano > 2036) {
    throw new Error('Informe um ano válido (2015 a 2036).');
  }

  const titulo = String(input.objeto_titulo ?? '').trim().slice(0, 300);
  if (!titulo) {
    throw new Error('Informe a descrição/objeto claro da emenda.');
  }

  const valorLuizianne = cleanMoney(input.valor_cota_luizianne);
  if (!valorLuizianne || valorLuizianne <= 0) {
    throw new Error('Informe o valor destinado ou apoiado pela Luizianne.');
  }

  const autoria = ALLOWED_AUTORIA.has(input.autoria_vinculo)
    ? input.autoria_vinculo
    : 'individual_luizianne';
  const modalidade = ALLOWED_MODALIDADES.has(input.modalidade) ? input.modalidade : 'individual';
  const rota = ALLOWED_ROTAS.has(input.rota_recurso) ? input.rota_recurso : 'direto_municipio';
  const sector = input.sector && ALLOWED_SECTORS.has(input.sector) ? input.sector : null;
  const stage =
    input.execution_stage && ALLOWED_STAGES.has(input.execution_stage)
      ? input.execution_stage
      : rota === 'via_governo_estado'
        ? 'no_estado_aguardando_repasse'
        : 'indicada';

  const casa = ano >= 2027 ? 'SF' : 'CD';
  const mandateCycle =
    ano >= 2027
      ? 'senado_2027_2035'
      : ano >= 2023
        ? 'camara_57_2023_2027'
        : ano >= 2019
          ? 'camara_56_2019_2023'
          : 'camara_55_2015_2019';

  const codigoClean =
    input.codigo_emenda?.trim().slice(0, 40) ||
    `LUIZ-${ano}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

  const tipoLabel =
    modalidade === 'pix'
      ? 'Emenda Individual - Transferências Especiais (PIX)'
      : modalidade === 'bancada'
        ? 'Emenda de Bancada (Cota/Apoio Luizianne Lins)'
        : modalidade === 'comissao'
          ? 'Emenda de Comissão (Apoio Luizianne Lins)'
          : 'Emenda Individual - Finalidade Definida';

  const dotacaoGlobal = cleanMoney(input.valor_dotacao_global) ?? valorLuizianne;
  const empenhado = cleanMoney(input.valor_empenhado) ?? 0;
  const pago = cleanMoney(input.valor_pago) ?? 0;

  const admin = createAdminClient();
  const { data: eoRow, error: eoErr } = await admin
    .from('emendas_orcamentarias')
    .insert({
      ano,
      casa,
      mandate_cycle: mandateCycle,
      source_origin: 'gabinete_manual',
      codigo_emenda: codigoClean,
      numero_emenda: input.numero_emenda?.trim().slice(0, 40) || null,
      tipo_emenda: tipoLabel,
      nome_autor:
        autoria === 'individual_luizianne'
          ? 'LUIZIANNE LINS'
          : 'LUIZIANNE LINS (COTA/APOIO)',
      descricao: titulo,
      esfera_destino_oficial: rota === 'via_governo_estado' ? 'estadual' : 'municipal',
      valor_dotacao: dotacaoGlobal,
      valor_empenhado: empenhado,
      valor_pago: pago,
      valor_pago_total: pago,
      orgao_orcamentario: input.orgao_orcamentario?.trim().slice(0, 180) || null,
      uf: 'CE',
    })
    .select('*')
    .single();

  if (eoErr || !eoRow) {
    throw new Error(eoErr?.message ?? 'Não foi possível criar a emenda (verifique se o código já existe).');
  }

  const savedBundle = await upsertEmendaTrackingAction({
    emenda_id: eoRow.id,
    codigo_emenda: eoRow.codigo_emenda,
    autoria_vinculo: autoria,
    valor_cota_luizianne: valorLuizianne,
    objeto_titulo: titulo,
    objeto_detalhado: input.objeto_detalhado ?? null,
    rota_recurso: rota,
    orgao_estadual: input.orgao_estadual ?? null,
    instrumento_estadual: input.instrumento_estadual ?? null,
    numero_oficio_indicacao: input.numero_oficio_indicacao ?? null,
    sector,
    modalidade,
    execution_stage: stage,
    allocations: input.allocations ?? [],
  });

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'EMENDA_MANUAL_CREATE',
    resourceType: 'emendas_orcamentarias',
    resourceId: eoRow.id,
    metadata: { codigo: codigoClean, autoria, rota, valorLuizianne },
  });

  revalidateEmendasAll();
  return {
    ...eoRow,
    tracking: savedBundle.tracking,
    allocations: savedBundle.allocations,
    documentos: [],
  };
}

export async function importEmendasCsvAction(
  items: Array<{
    ano: number;
    codigo_emenda?: string;
    autoria_vinculo?: string;
    modalidade?: string;
    rota_recurso?: string;
    orgao_estadual?: string;
    orgao_orcamentario?: string;
    objeto_titulo: string;
    municipality_name?: string;
    entidade_nome?: string;
    entidade_cnpj?: string;
    sector?: string;
    valor_indicado: number;
    valor_empenhado?: number;
    valor_pago?: number;
  }>,
) {
  await requireTabAccess('emendas', { isAction: true });
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Nenhuma linha válida encontrada na planilha.');
  }
  if (items.length > 500) {
    throw new Error('Limite máximo de 500 linhas por importação.');
  }

  const admin = createAdminClient();
  const { data: muns } = await admin.from('ceara_municipalities').select('ibge_code, name');
  const munMap = new Map<string, string>();
  for (const m of muns ?? []) {
    const norm = m.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .trim();
    munMap.set(norm, m.ibge_code);
  }

  let createdCount = 0;
  for (const row of items) {
    const munNorm = (row.municipality_name ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/\s*-\s*CE$/i, '')
      .trim();
    const ibge = munMap.get(munNorm) ?? null;
    const rota =
      row.rota_recurso && ALLOWED_ROTAS.has(row.rota_recurso)
        ? row.rota_recurso
        : row.orgao_estadual
          ? 'via_governo_estado'
          : row.entidade_nome
            ? 'direto_entidade'
            : 'direto_municipio';

    await createManualEmendaAction({
      ano: row.ano || new Date().getFullYear(),
      codigo_emenda: row.codigo_emenda || null,
      autoria_vinculo: row.autoria_vinculo || 'individual_luizianne',
      modalidade: row.modalidade || 'individual',
      sector: row.sector || null,
      orgao_orcamentario: row.orgao_orcamentario || null,
      objeto_titulo: row.objeto_titulo,
      rota_recurso: rota,
      orgao_estadual: row.orgao_estadual || null,
      valor_cota_luizianne: row.valor_indicado,
      valor_empenhado: row.valor_empenhado ?? 0,
      valor_pago: row.valor_pago ?? 0,
      allocations:
        ibge || row.entidade_nome
          ? [
              {
                tipo_destinacao: row.entidade_nome ? 'repasse_entidade' : 'repasse_municipio',
                municipality_ibge: ibge,
                entidade_nome: row.entidade_nome || null,
                entidade_cnpj: row.entidade_cnpj || null,
                valor_indicado: row.valor_indicado,
                valor_empenhado: row.valor_empenhado ?? null,
                valor_repassado_pago: row.valor_pago ?? null,
              },
            ]
          : [],
    });
    createdCount++;
  }

  revalidateEmendasAll();
  return { importedCount: createdCount };
}

export async function upsertEmendaTrackingAction(input: EmendaTrackingInput) {
  const { userId, email } = await requireTabAccess('emendas', { isAction: true });
  if (!input.emenda_id || !Number.isInteger(Number(input.emenda_id))) {
    throw new Error('Emenda inválida.');
  }

  const stage = ALLOWED_STAGES.has(input.execution_stage)
    ? input.execution_stage
    : 'aguardando_plano';
  const autoria =
    input.autoria_vinculo && ALLOWED_AUTORIA.has(input.autoria_vinculo)
      ? input.autoria_vinculo
      : 'individual_luizianne';
  const rota =
    input.rota_recurso && ALLOWED_ROTAS.has(input.rota_recurso)
      ? input.rota_recurso
      : 'a_definir';

  const admin = createAdminClient();

  const [{ data: allMuns }, { data: allStks }] = await Promise.all([
    admin.from('ceara_municipalities').select('id, ibge_code, name'),
    admin.from('stakeholders').select('id, name, type, cnpj, municipality_id, municipality_ibge, municipality_name'),
  ]);

  const munByIbge = new Map<string, { id: number; ibge_code: string; name: string }>();
  for (const m of allMuns ?? []) munByIbge.set(m.ibge_code, m);

  const stkById = new Map<number, any>();
  for (const s of allStks ?? []) stkById.set(s.id, s);

  const cleanAllocations: any[] = [];
  for (let idx = 0; idx < (input.allocations ?? []).slice(0, 30).length; idx++) {
    const a = input.allocations![idx];
    const destKind = ALLOWED_DEST_KINDS.has(a.tipo_destinacao)
      ? a.tipo_destinacao
      : 'repasse_entidade';
    const stk = a.stakeholder_id ? stkById.get(Number(a.stakeholder_id)) : null;
    const mun =
      (a.municipality_ibge ? munByIbge.get(a.municipality_ibge) : null) ??
      (stk?.municipality_ibge ? munByIbge.get(stk.municipality_ibge) : null) ??
      null;

    const entTipo =
      a.entidade_tipo && ALLOWED_ENTITY_TYPES.has(a.entidade_tipo)
        ? a.entidade_tipo
        : stk?.type === 'prefeitura'
          ? 'prefeitura'
          : destKind.startsWith('ficou_governo_estado')
            ? 'secretaria_estadual'
            : 'outro';

    const allocStage =
      a.execution_stage && ALLOWED_STAGES.has(a.execution_stage)
        ? a.execution_stage
        : destKind === 'ficou_governo_estado_pendente'
          ? 'no_estado_aguardando_repasse'
          : stage;

    cleanAllocations.push({
      emenda_id: Number(input.emenda_id),
      position_order: idx + 1,
      tipo_destinacao: destKind,
      municipality_id: mun?.id ?? null,
      municipality_ibge: mun?.ibge_code ?? null,
      municipality_name: mun?.name ?? null,
      stakeholder_id: stk?.id ?? null,
      entidade_nome:
        a.entidade_nome?.trim().slice(0, 200) ||
        stk?.name ||
        (destKind.startsWith('ficou_governo_estado')
          ? input.orgao_estadual?.trim() || 'Governo do Estado do Ceará'
          : mun
            ? `Município de ${mun.name}`
            : null),
      entidade_cnpj:
        a.entidade_cnpj?.trim().slice(0, 20) || stk?.cnpj || null,
      entidade_tipo: entTipo,
      objeto_especifico: a.objeto_especifico?.trim().slice(0, 600) || null,
      sector:
        (a.sector && ALLOWED_SECTORS.has(a.sector) ? a.sector : null) ??
        (input.sector && ALLOWED_SECTORS.has(input.sector) ? input.sector : null),
      valor_indicado: cleanMoney(a.valor_indicado),
      valor_empenhado: cleanMoney(a.valor_empenhado),
      valor_repassado_pago: cleanMoney(a.valor_repassado_pago),
      data_repasse: a.data_repasse ? a.data_repasse.slice(0, 10) : null,
      documento_repasse: a.documento_repasse?.trim().slice(0, 120) || null,
      execution_stage: allocStage,
      bottleneck_reason: a.bottleneck_reason?.trim().slice(0, 600) || null,
      delivery_description: a.delivery_description?.trim().slice(0, 1000) || null,
      delivered_at: a.delivered_at ? a.delivered_at.slice(0, 10) : null,
      origin_demand_id: a.origin_demand_id ? Number(a.origin_demand_id) : null,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    });
  }

  // Espelha o 1º município/entidade em emenda_tracking para compatibilidade total com todas as views
  const firstMunicipalAlloc = cleanAllocations.find((x) => x.municipality_id || x.stakeholder_id);
  const fallbackMun = input.real_municipality_ibge
    ? munByIbge.get(input.real_municipality_ibge) ?? null
    : firstMunicipalAlloc?.municipality_ibge
      ? munByIbge.get(firstMunicipalAlloc.municipality_ibge) ?? null
      : null;

  const primaryStkId =
    input.stakeholder_id
      ? Number(input.stakeholder_id)
      : firstMunicipalAlloc?.stakeholder_id ?? null;

  if (input.manual_financials) {
    const mf = input.manual_financials;
    const patchEo: Record<string, any> = { updated_at: new Date().toISOString() };
    if (mf.orgao_orcamentario !== undefined) {
      patchEo.orgao_orcamentario = mf.orgao_orcamentario?.trim().slice(0, 180) || null;
    }
    if (mf.numero_emenda !== undefined) {
      patchEo.numero_emenda = mf.numero_emenda?.trim().slice(0, 40) || null;
    }
    if (mf.valor_dotacao !== undefined && cleanMoney(mf.valor_dotacao) !== null) {
      patchEo.valor_dotacao = cleanMoney(mf.valor_dotacao);
    }
    if (mf.valor_empenhado !== undefined && cleanMoney(mf.valor_empenhado) !== null) {
      patchEo.valor_empenhado = cleanMoney(mf.valor_empenhado);
    }
    if (mf.valor_pago !== undefined && cleanMoney(mf.valor_pago) !== null) {
      patchEo.valor_pago = cleanMoney(mf.valor_pago);
      patchEo.valor_pago_total = cleanMoney(mf.valor_pago);
    }
    if (input.objeto_titulo?.trim()) {
      patchEo.descricao = input.objeto_titulo.trim().slice(0, 300);
    }
    await admin.from('emendas_orcamentarias').update(patchEo).eq('id', Number(input.emenda_id));
  }

  const rowPayload = {
    emenda_id: Number(input.emenda_id),
    codigo_emenda: input.codigo_emenda?.trim() || null,
    autoria_vinculo: autoria,
    valor_cota_luizianne: cleanMoney(input.valor_cota_luizianne),
    objeto_titulo: input.objeto_titulo?.trim().slice(0, 300) || null,
    objeto_detalhado: input.objeto_detalhado?.trim().slice(0, 3000) || null,
    rota_recurso: rota,
    orgao_estadual: input.orgao_estadual?.trim().slice(0, 180) || null,
    instrumento_estadual: input.instrumento_estadual?.trim().slice(0, 180) || null,
    valor_recebido_estado: cleanMoney(input.valor_recebido_estado),
    numero_oficio_indicacao: input.numero_oficio_indicacao?.trim().slice(0, 80) || null,
    stakeholder_id: primaryStkId,
    real_municipality_id: fallbackMun?.id ?? null,
    real_municipality_ibge: fallbackMun?.ibge_code || null,
    real_municipality_name: fallbackMun?.name || null,
    sector: input.sector && ALLOWED_SECTORS.has(input.sector) ? input.sector : null,
    modalidade:
      input.modalidade && ALLOWED_MODALIDADES.has(input.modalidade) ? input.modalidade : null,
    origin_demand_id: input.origin_demand_id ? Number(input.origin_demand_id) : null,
    execution_stage: stage,
    bottleneck_reason: input.bottleneck_reason?.trim().slice(0, 1000) || null,
    delivery_description: input.delivery_description?.trim().slice(0, 2000) || null,
    delivered_at: input.delivered_at ? input.delivered_at.slice(0, 10) : null,
    evidence_urls: normalizeProtectedAttachmentList(input.evidence_urls, 8),
    tracking_notes: input.tracking_notes?.trim().slice(0, 2000) || null,
    confidential_notes: input.confidential_notes?.trim().slice(0, 2000) || null,
    updated_by: userId,
    updated_at: new Date().toISOString(),
  };

  const { data: savedTracking, error: trackErr } = await admin
    .from('emenda_tracking')
    .upsert(rowPayload, { onConflict: 'emenda_id' })
    .select('*')
    .single();
  if (trackErr) throw new Error(trackErr.message);

  let savedAllocations: any[] = [];
  if (input.allocations !== undefined) {
    await admin.from('emenda_allocations').delete().eq('emenda_id', Number(input.emenda_id));
    if (cleanAllocations.length > 0) {
      const { data: insertedAllocs, error: allocErr } = await admin
        .from('emenda_allocations')
        .insert(cleanAllocations)
        .select('*')
        .order('position_order', { ascending: true });
      if (allocErr) throw new Error(allocErr.message);
      savedAllocations = insertedAllocs ?? [];
    }
  }

  // Amarra demandas vinculadas à emenda
  const linkedDemandIds = new Set<number>();
  if (rowPayload.origin_demand_id) linkedDemandIds.add(rowPayload.origin_demand_id);
  for (const a of cleanAllocations) {
    if (a.origin_demand_id) linkedDemandIds.add(a.origin_demand_id);
  }
  if (linkedDemandIds.size > 0) {
    await admin
      .from('demands')
      .update({ emenda_id: rowPayload.emenda_id, updated_at: new Date().toISOString() })
      .in('id', Array.from(linkedDemandIds));
  }

  await logSecurityAudit({
    actorId: userId,
    actorEmail: email,
    action: 'EMENDA_TRACKING_UPSERT',
    resourceType: 'emenda_tracking',
    resourceId: rowPayload.emenda_id,
    metadata: {
      autoria,
      rota,
      stage,
      allocationsCount: savedAllocations.length,
    },
  });

  revalidateEmendasAll();
  return {
    tracking: savedTracking,
    allocations: savedAllocations,
  };
}
