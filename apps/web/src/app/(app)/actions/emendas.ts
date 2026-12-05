'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess, logSecurityAudit } from '@/lib/auth-guard';
import {
  normalizeProtectedAttachmentList,
  uploadProtectedFile,
} from '@/lib/storage-security';
import { revalidatePath } from 'next/cache';
import type {
  CobrancaRegularizacao,
  EquilibrioMunicipio,
  ExtratoInstitucional,
  ExtratoLinha,
  ImpedimentoChecklist,
  LoaCotaResumo,
  PautaRow,
  PlanilhaEmendaRow,
  PonteEstadoItem,
  RadarItem,
  RadarNivel,
  RepasseParcela,
  SaudeSubclasse,
  TimelineMarco,
} from '../emendas/emendas-v3.types';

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

// ============================================================================
// Emendas v3 — Etapas M2 (radar anti-perda), M3 (ponte Estado + parcelas),
// M4 (cota LOA, demanda -> pré-indicação, planilha) e extras E1–E4.
// Regra inviolável: só emendas de autoria/apoio da Senadora Luizianne Lins.
// Custo R$ 0: apenas dados internos + dados públicos já sincronizados.
// ============================================================================

const CHECKLIST_KEYS: Array<keyof ImpedimentoChecklist> = [
  'cauc',
  'planoTrabalho',
  'projetoMandataria',
  'licitacao',
  'contaBancaria',
];

const CHECKLIST_LABELS: Record<keyof ImpedimentoChecklist, string> = {
  cauc: 'CAUC regular',
  planoTrabalho: 'Plano de trabalho aprovado',
  projetoMandataria: 'Projeto aceito pela mandatária',
  licitacao: 'Licitação concluída',
  contaBancaria: 'Conta bancária específica',
};

const ALLOWED_SAUDE_SUBCLASSES = new Set(['custeio_mac', 'custeio_pap', 'equipamento', 'obra']);

const DEMANDA_STATUS_FECHADOS = ['atendida', 'resolvido', 'arquivada', 'arquivado'];

const EO_V3_COLUMNS =
  'id, ano, codigo_emenda, numero_emenda, tipo_emenda, nome_autor, descricao, descricao_funcao, funcao, localidade_gasto, municipio, esfera_destino_oficial, valor_dotacao, valor_empenhado, valor_pago, valor_pago_total, valor_resto_inscrito, valor_resto_cancelado, valor_resto_pago, orgao_orcamentario, favorecido_principal_nome, created_at';

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toEmendaIdNumber(id: string | number): number | null {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Regra "100% origem na Luizianne": linhas sem autor (manuais/legadas) ou com LUIZIANNE no autor. */
function isOrigemLuizianne(eo: { nome_autor?: string | null } | null | undefined): boolean {
  if (!eo) return false;
  const autor = (eo.nome_autor ?? '').trim();
  return autor === '' || /LUIZIANNE/i.test(autor);
}

function normalizeText(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim();
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(fromIso: string | null | undefined, toIso: string): number | null {
  if (!fromIso) return null;
  const a = Date.parse(String(fromIso).slice(0, 10));
  const b = Date.parse(toIso);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

function cleanDate(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) ? s : null;
}

function normalizeChecklist(raw: unknown): ImpedimentoChecklist {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    cauc: src.cauc === true,
    planoTrabalho: src.planoTrabalho === true,
    projetoMandataria: src.projetoMandataria === true,
    licitacao: src.licitacao === true,
    contaBancaria: src.contaBancaria === true,
  };
}

function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function isSaudeEmenda(eo: any, tracking: any, allocs: any[]): boolean {
  if (tracking?.sector === 'saude') return true;
  if (tracking?.saude_subclasse) return true;
  if (allocs.some((a) => a.sector === 'saude')) return true;
  const funcao = normalizeText(eo?.descricao_funcao ?? eo?.funcao);
  return funcao.includes('SAUDE') || String(eo?.funcao ?? '').trim() === '10';
}

function valorIndicadoEmenda(eo: any, tracking: any): number {
  return num(tracking?.valor_cota_luizianne ?? eo?.valor_dotacao);
}

function valorPagoEmenda(eo: any): number {
  return Math.max(num(eo?.valor_pago_total), num(eo?.valor_pago));
}

function groupBy<T>(rows: T[], key: (r: T) => number | string | null | undefined): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k === null || k === undefined) continue;
    const ks = String(k);
    const arr = map.get(ks);
    if (arr) arr.push(r);
    else map.set(ks, [r]);
  }
  return map;
}

interface EmendaBundleV3 {
  eo: any;
  tracking: any | null;
  allocations: any[];
  documentos: any[];
  parcelas: any[];
}

/** Carrega emendas (filtradas pela regra de origem Luizianne) com tracking, destinos, documentos e parcelas. */
async function loadEmendaBundlesV3(emendaIds?: number[]): Promise<EmendaBundleV3[]> {
  const admin = createAdminClient();
  const filterIds = Boolean(emendaIds && emendaIds.length > 0);
  let eoQuery = admin.from('emendas_orcamentarias').select(EO_V3_COLUMNS).limit(5000);
  if (filterIds) eoQuery = eoQuery.in('id', emendaIds!);
  const { data: eoRows, error } = await eoQuery;
  if (error) throw new Error(error.message);
  const emendas = (eoRows ?? []).filter(isOrigemLuizianne);
  if (emendas.length === 0) return [];
  const ids = emendas.map((e: any) => e.id as number);

  let trackQ = admin.from('emenda_tracking').select('*');
  let allocQ = admin
    .from('emenda_allocations')
    .select('*')
    .order('position_order', { ascending: true })
    .limit(10000);
  let docsQ = admin
    .from('emenda_documentos')
    .select(
      'id, emenda_id, codigo_documento, fase, data_documento, valor, cnpj_favorecido, nome_favorecido, tipo_favorecido',
    )
    .order('data_documento', { ascending: true })
    .limit(20000);
  let parcQ = admin
    .from('emenda_repasse_parcelas')
    .select('*')
    .order('numero_parcela', { ascending: true })
    .limit(20000);
  if (filterIds) {
    trackQ = trackQ.in('emenda_id', ids);
    allocQ = allocQ.in('emenda_id', ids);
    docsQ = docsQ.in('emenda_id', ids);
    parcQ = parcQ.in('emenda_id', ids);
  }

  const [trackRes, allocRes, docsRes, parcRes] = await Promise.all([trackQ, allocQ, docsQ, parcQ]);

  const trackBy = new Map<string, any>();
  for (const t of trackRes.data ?? []) trackBy.set(String(t.emenda_id), t);
  const allocBy = groupBy<any>(allocRes.data ?? [], (a) => a.emenda_id);
  const docsBy = groupBy<any>(docsRes.data ?? [], (d) => d.emenda_id);
  // Se a migration 033 ainda não foi aplicada, a tabela de parcelas não existe: degrada para vazio.
  const parcBy = groupBy<any>(parcRes.error ? [] : (parcRes.data ?? []), (p) => p.emenda_id);

  return emendas.map((eo: any) => ({
    eo,
    tracking: trackBy.get(String(eo.id)) ?? null,
    allocations: allocBy.get(String(eo.id)) ?? [],
    documentos: docsBy.get(String(eo.id)) ?? [],
    parcelas: parcBy.get(String(eo.id)) ?? [],
  }));
}

function destinoPrincipal(b: EmendaBundleV3): { municipio: string | null; destinatario: string | null } {
  const alloc =
    b.allocations.find((a) => !String(a.tipo_destinacao ?? '').startsWith('ficou_governo_estado')) ??
    b.allocations[0] ??
    null;
  return {
    municipio: alloc?.municipality_name ?? b.tracking?.real_municipality_name ?? b.eo.municipio ?? null,
    destinatario: alloc?.entidade_nome ?? b.eo.favorecido_principal_nome ?? null,
  };
}

// ── M2: Radar anti-perda ────────────────────────────────────────────────────

const RADAR_PESO: Record<RadarNivel, number> = { critico: 3, alto: 2, medio: 1 };

export async function getRadarAntiPerda(): Promise<RadarItem[]> {
  await requireTabAccess('emendas', { isAction: true });
  const bundles = await loadEmendaBundlesV3();
  const hoje = todayIso();
  const anoAtual = new Date().getFullYear();
  const out: RadarItem[] = [];

  for (const b of bundles) {
    const { eo, tracking } = b;
    const stage: string | null = tracking?.execution_stage ?? null;
    const entregue = stage === 'entregue_inaugurado';
    const motivos: string[] = [];
    let nivel: RadarNivel | null = null;
    const bump = (n: RadarNivel, motivo: string) => {
      motivos.push(motivo);
      if (nivel === null || RADAR_PESO[n] > RADAR_PESO[nivel]) nivel = n;
    };

    const rapInscrito = num(eo.valor_resto_inscrito);
    const rapPago = num(eo.valor_resto_pago);
    const rapCancelado = num(eo.valor_resto_cancelado);
    const rapAberto = Math.max(0, rapInscrito - rapPago - rapCancelado);

    if (rapCancelado > 0) {
      bump('critico', `Resto a pagar cancelado: ${formatBRL(rapCancelado)} perdido(s)`);
    }
    if (rapAberto > 0.01) {
      const idade = anoAtual - num(eo.ano);
      bump(
        idade >= 2 ? 'critico' : 'alto',
        `RAP inscrito não pago/liquidado: ${formatBRL(rapAberto)}${idade >= 2 ? ' (risco de cancelamento)' : ''}`,
      );
    }

    const empenhado = num(eo.valor_empenhado);
    const pago = valorPagoEmenda(eo);
    if (!entregue && empenhado > 0 && pago <= 0 && num(eo.ano) < anoAtual) {
      bump('medio', 'Empenhada em exercício anterior e ainda sem pagamento');
    }

    const checklist = normalizeChecklist(tracking?.impedimento_checklist);
    const pendentes = CHECKLIST_KEYS.filter((k) => !checklist[k]).map((k) => CHECKLIST_LABELS[k]);
    const checklistIniciado = Boolean(tracking?.checklist_updated_at);
    if (!entregue && checklistIniciado && pendentes.length > 0) {
      bump(pendentes.length >= 3 ? 'alto' : 'medio', `Impedimento técnico pendente: ${pendentes.join(', ')}`);
    }
    if (stage === 'travado_pendencia') {
      bump('alto', `Execução travada${tracking?.bottleneck_reason ? `: ${tracking.bottleneck_reason}` : ''}`);
    }

    const prazo = cleanDate(tracking?.prazo_regularizacao);
    let diasParaPrazo: number | null = null;
    if (prazo) {
      diasParaPrazo = daysBetween(hoje, prazo);
      if (diasParaPrazo !== null && !entregue) {
        if (diasParaPrazo < 0) {
          bump('critico', `Prazo de regularização vencido há ${Math.abs(diasParaPrazo)} dia(s)`);
        } else if (diasParaPrazo <= 10) {
          bump('critico', `Prazo de regularização vence em ${diasParaPrazo} dia(s)`);
        } else if (diasParaPrazo <= 30) {
          bump('alto', `Prazo de regularização vence em ${diasParaPrazo} dia(s)`);
        }
      }
    }

    const nivelFinal = nivel as RadarNivel | null;
    if (!nivelFinal) continue;
    const destino = destinoPrincipal(b);
    out.push({
      emendaId: String(eo.id),
      codigoEmenda: eo.codigo_emenda ?? null,
      ano: num(eo.ano),
      objeto: tracking?.objeto_titulo ?? eo.descricao ?? null,
      municipio: destino.municipio,
      destinatario: destino.destinatario,
      valorIndicado: valorIndicadoEmenda(eo, tracking),
      valorEmpenhado: empenhado,
      valorPago: pago,
      valorRapInscrito: rapInscrito,
      valorRapCancelado: rapCancelado,
      nivel: nivelFinal,
      motivos,
      diasParaPrazo,
      prazoRegularizacao: prazo,
      checklist,
      checklistPendentes: pendentes,
      checklistObservacao: tracking?.checklist_observacao ?? null,
      executionStage: stage,
    });
  }

  return out.sort((a, b) => {
    const d = RADAR_PESO[b.nivel] - RADAR_PESO[a.nivel];
    if (d !== 0) return d;
    const pa = a.diasParaPrazo ?? Number.MAX_SAFE_INTEGER;
    const pb = b.diasParaPrazo ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return b.valorIndicado - a.valorIndicado;
  });
}

async function assertEmendaLuizianne(id: number): Promise<boolean> {
  const admin = createAdminClient();
  const { data: eo } = await admin
    .from('emendas_orcamentarias')
    .select('id, nome_autor')
    .eq('id', id)
    .maybeSingle();
  return Boolean(eo && isOrigemLuizianne(eo));
}

export async function updateEmendaChecklist(
  emendaId: string,
  input: { checklist: ImpedimentoChecklist; prazoRegularizacao: string | null; observacao?: string },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { userId, email } = await requireTabAccess('emendas', { isAction: true });
    const id = toEmendaIdNumber(emendaId);
    if (!id) return { ok: false, error: 'Emenda inválida.' };
    const prazo = input.prazoRegularizacao ? cleanDate(input.prazoRegularizacao) : null;
    if (input.prazoRegularizacao && !prazo) {
      return { ok: false, error: 'Prazo de regularização inválido (use AAAA-MM-DD).' };
    }
    if (!(await assertEmendaLuizianne(id))) return { ok: false, error: 'Emenda não encontrada.' };

    const checklist = normalizeChecklist(input.checklist);
    const admin = createAdminClient();
    const { error } = await admin.from('emenda_tracking').upsert(
      {
        emenda_id: id,
        impedimento_checklist: checklist,
        prazo_regularizacao: prazo,
        checklist_observacao: input.observacao?.trim().slice(0, 1000) || null,
        checklist_updated_at: new Date().toISOString(),
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'emenda_id' },
    );
    if (error) return { ok: false, error: error.message };

    await logSecurityAudit({
      actorId: userId,
      actorEmail: email,
      action: 'EMENDA_CHECKLIST_UPDATE',
      resourceType: 'emenda_tracking',
      resourceId: id,
      metadata: { checklist, prazo },
    });
    revalidateEmendasAll();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Falha ao salvar checklist.' };
  }
}

function whatsappDigits(raw: string | null | undefined): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  return `55${digits.replace(/^0+/, '')}`;
}

export async function getCobrancaRegularizacao(emendaId: string): Promise<CobrancaRegularizacao> {
  await requireTabAccess('emendas', { isAction: true });
  const id = toEmendaIdNumber(emendaId);
  if (!id) throw new Error('Emenda inválida.');
  const [b] = await loadEmendaBundlesV3([id]);
  if (!b) throw new Error('Emenda não encontrada.');

  const stakeholderId =
    b.tracking?.stakeholder_id ?? b.allocations.find((a) => a.stakeholder_id)?.stakeholder_id ?? null;

  let stk: any = null;
  if (stakeholderId) {
    const admin = createAdminClient();
    const { data } = await admin
      .from('stakeholders')
      .select('id, name, short_name, leader_name, phone, whatsapp, focal_contact_name, focal_contact_phone')
      .eq('id', stakeholderId)
      .maybeSingle();
    stk = data ?? null;
  }

  const contatoNome: string | null = stk?.focal_contact_name ?? stk?.leader_name ?? stk?.name ?? null;
  const telefone: string | null = stk?.focal_contact_phone ?? stk?.whatsapp ?? stk?.phone ?? null;

  const checklist = normalizeChecklist(b.tracking?.impedimento_checklist);
  const pendentes = CHECKLIST_KEYS.filter((k) => !checklist[k]).map((k) => CHECKLIST_LABELS[k]);
  const prazo = cleanDate(b.tracking?.prazo_regularizacao);
  const prazoBr = prazo ? prazo.split('-').reverse().join('/') : null;
  const valor = valorIndicadoEmenda(b.eo, b.tracking);
  const objeto = b.tracking?.objeto_titulo ?? b.eo.descricao ?? 'objeto da emenda';
  const destino = destinoPrincipal(b);

  const linhas: string[] = [
    `Prezado(a)${contatoNome ? ` ${contatoNome}` : ''}, aqui é do Gabinete da Senadora Luizianne Lins.`,
    '',
    `Referente à emenda ${b.eo.codigo_emenda ?? `#${b.eo.id}`} (LOA ${b.eo.ano}) — ${objeto}${
      destino.destinatario ? `, destinada a ${destino.destinatario}` : ''
    }, no valor de ${formatBRL(valor)}.`,
    '',
    pendentes.length > 0
      ? `Constam pendências técnicas que impedem o pagamento: ${pendentes.join('; ')}.`
      : 'Solicitamos confirmar a situação da documentação técnica para liberação do pagamento.',
  ];
  if (b.tracking?.checklist_observacao) linhas.push(`Observação: ${b.tracking.checklist_observacao}`);
  if (prazoBr) linhas.push(`Prazo para regularização: ${prazoBr}. Após essa data o recurso pode ser perdido.`);
  linhas.push('', 'Pedimos retorno com a previsão de regularização. Obrigado(a).');
  const mensagem = linhas.join('\n');

  const digits = whatsappDigits(telefone);
  return {
    contatoNome,
    telefone,
    whatsappUrl: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(mensagem)}` : null,
    mensagem,
  };
}

// ── M3: Parcelas de repasse (append-only) ──────────────────────────────────

function mapParcela(p: any): RepasseParcela {
  return {
    id: String(p.id),
    emendaId: String(p.emenda_id),
    destinoId: p.allocation_id !== null && p.allocation_id !== undefined ? String(p.allocation_id) : null,
    destinoNome: p.destino_nome ?? null,
    municipioIbge: p.municipality_ibge ?? null,
    numeroParcela: num(p.numero_parcela),
    valor: num(p.valor),
    dataPagamento: String(p.data_pagamento ?? '').slice(0, 10),
    observacao: p.observacao ?? null,
    createdAt: p.created_at ?? '',
  };
}

export async function listRepasseParcelas(emendaId: string): Promise<RepasseParcela[]> {
  await requireTabAccess('emendas', { isAction: true });
  const id = toEmendaIdNumber(emendaId);
  if (!id) return [];
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('emenda_repasse_parcelas')
    .select('*')
    .eq('emenda_id', id)
    .order('numero_parcela', { ascending: true })
    .order('data_pagamento', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapParcela);
}

export async function addRepasseParcela(input: {
  emendaId: string;
  destinoId?: string | null;
  numeroParcela: number;
  valor: number;
  dataPagamento: string;
  observacao?: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const { userId, email } = await requireTabAccess('emendas', { isAction: true });
    const id = toEmendaIdNumber(input.emendaId);
    if (!id) return { ok: false, error: 'Emenda inválida.' };
    const numero = Number(input.numeroParcela);
    if (!Number.isInteger(numero) || numero < 1 || numero > 999) {
      return { ok: false, error: 'Número da parcela inválido.' };
    }
    const valor = cleanMoney(input.valor);
    if (!valor || valor <= 0) return { ok: false, error: 'Informe o valor da parcela.' };
    const dataPag = cleanDate(input.dataPagamento);
    if (!dataPag) return { ok: false, error: 'Data de pagamento inválida (use AAAA-MM-DD).' };
    if (!(await assertEmendaLuizianne(id))) return { ok: false, error: 'Emenda não encontrada.' };

    const admin = createAdminClient();
    let alloc: any = null;
    const destinoId = input.destinoId ? Number(input.destinoId) : null;
    if (destinoId) {
      const { data: a } = await admin
        .from('emenda_allocations')
        .select('id, emenda_id, entidade_nome, municipality_ibge, municipality_name')
        .eq('id', destinoId)
        .maybeSingle();
      if (!a || Number(a.emenda_id) !== id) {
        return { ok: false, error: 'Destino não pertence a esta emenda.' };
      }
      alloc = a;
    }

    // Nunca sobrescreve: bloqueia só a duplicidade exata (mesma emenda, destino e nº de parcela).
    let dupQ = admin
      .from('emenda_repasse_parcelas')
      .select('id')
      .eq('emenda_id', id)
      .eq('numero_parcela', numero);
    dupQ = alloc ? dupQ.eq('allocation_id', alloc.id) : dupQ.is('allocation_id', null);
    const { data: dup } = await dupQ.limit(1);
    if (dup && dup.length > 0) {
      return { ok: false, error: `A parcela nº ${numero} já foi registrada para este destino.` };
    }

    const { data: created, error } = await admin
      .from('emenda_repasse_parcelas')
      .insert({
        emenda_id: id,
        allocation_id: alloc?.id ?? null,
        destino_nome: alloc?.entidade_nome ?? alloc?.municipality_name ?? null,
        municipality_ibge: alloc?.municipality_ibge ?? null,
        numero_parcela: numero,
        valor,
        data_pagamento: dataPag,
        observacao: input.observacao?.trim().slice(0, 1000) || null,
        created_by: userId,
      })
      .select('id')
      .single();
    if (error) return { ok: false, error: error.message };

    await logSecurityAudit({
      actorId: userId,
      actorEmail: email,
      action: 'EMENDA_PARCELA_CREATE',
      resourceType: 'emenda_repasse_parcelas',
      resourceId: created?.id ?? null,
      metadata: { emendaId: id, numero, valor, dataPag, allocationId: alloc?.id ?? null },
    });
    revalidateEmendasAll();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Falha ao registrar parcela.' };
  }
}

export async function deleteRepasseParcela(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { userId, email } = await requireTabAccess('emendas', { isAction: true });
    const pid = Number(id);
    if (!Number.isInteger(pid) || pid <= 0) return { ok: false, error: 'Parcela inválida.' };
    const admin = createAdminClient();
    const { data: existing } = await admin
      .from('emenda_repasse_parcelas')
      .select('id, emenda_id, numero_parcela, valor, data_pagamento')
      .eq('id', pid)
      .maybeSingle();
    if (!existing) return { ok: false, error: 'Parcela não encontrada.' };
    const { error } = await admin.from('emenda_repasse_parcelas').delete().eq('id', pid);
    if (error) return { ok: false, error: error.message };
    await logSecurityAudit({
      actorId: userId,
      actorEmail: email,
      action: 'EMENDA_PARCELA_DELETE',
      resourceType: 'emenda_repasse_parcelas',
      resourceId: pid,
      metadata: existing,
    });
    revalidateEmendasAll();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Falha ao excluir parcela.' };
  }
}

// ── M3: Ponte Estado (recurso pago ao CNPJ estadual ainda não repassado) ──

function computePonteEstado(b: EmendaBundleV3, hoje: string): PonteEstadoItem | null {
  const { eo, tracking } = b;
  const obsEstado = b.documentos.filter((d) => d.fase === 'pagamento' && d.tipo_favorecido === 'governo_estado');
  const viaEstado = tracking?.rota_recurso === 'via_governo_estado';
  if (obsEstado.length === 0 && !viaEstado) return null;

  const somaObs = obsEstado.reduce((acc, d) => acc + num(d.valor), 0);
  const valorEntrouEstado =
    somaObs > 0 ? somaObs : num(tracking?.valor_recebido_estado) || (viaEstado ? valorPagoEmenda(eo) : 0);
  if (valorEntrouEstado <= 0) return null;

  const somaParcelas = b.parcelas.reduce((acc, p) => acc + num(p.valor), 0);
  const somaAllocRepasse = b.allocations
    .filter((a) => !String(a.tipo_destinacao ?? '').startsWith('ficou_governo_estado'))
    .reduce((acc, a) => acc + num(a.valor_repassado_pago), 0);
  const usoEstadual = b.allocations
    .filter((a) => a.tipo_destinacao === 'ficou_governo_estado_uso_estadual')
    .reduce((acc, a) => acc + num(a.valor_indicado ?? a.valor_repassado_pago), 0);
  const valorRepassado = Math.max(somaParcelas, somaAllocRepasse);
  const saldoPendente = Number(Math.max(0, valorEntrouEstado - valorRepassado - usoEstadual).toFixed(2));

  const primeiraOb = obsEstado.find((d) => d.data_documento) ?? obsEstado[0] ?? null;
  const dataOb = cleanDate(primeiraOb?.data_documento);
  const destino = destinoPrincipal(b);

  return {
    emendaId: String(eo.id),
    codigoEmenda: eo.codigo_emenda ?? null,
    ano: num(eo.ano),
    objeto: tracking?.objeto_titulo ?? eo.descricao ?? null,
    orgaoEstadual: tracking?.orgao_estadual ?? primeiraOb?.nome_favorecido ?? null,
    dataObFederal: dataOb,
    numeroOb: primeiraOb?.codigo_documento ?? null,
    diasNoEstado: dataOb ? daysBetween(dataOb, hoje) : null,
    valorEntrouEstado: Number(valorEntrouEstado.toFixed(2)),
    valorRepassado: Number(valorRepassado.toFixed(2)),
    saldoPendente,
    municipio: destino.municipio,
    destinatario: destino.destinatario,
  };
}

export async function getPontesEstado(): Promise<PonteEstadoItem[]> {
  await requireTabAccess('emendas', { isAction: true });
  const bundles = await loadEmendaBundlesV3();
  const hoje = todayIso();
  return bundles
    .map((b) => computePonteEstado(b, hoje))
    .filter((x): x is PonteEstadoItem => x !== null && x.saldoPendente > 0.01)
    .sort(
      (a, b) => (b.diasNoEstado ?? -1) - (a.diasNoEstado ?? -1) || b.saldoPendente - a.saldoPendente,
    );
}

export async function getPautaSecretaria(orgao: string): Promise<PautaRow[]> {
  const pontes = await getPontesEstado();
  const alvo = normalizeText(orgao);
  const filtradas =
    !alvo || alvo === 'TODOS' || alvo === 'TODAS'
      ? pontes
      : pontes.filter((p) => normalizeText(p.orgaoEstadual).includes(alvo));
  return filtradas.map((p) => ({
    emendaId: p.emendaId,
    codigoEmenda: p.codigoEmenda,
    numeroOb: p.numeroOb,
    dataOb: p.dataObFederal,
    destinatario: p.destinatario ?? p.municipio,
    municipio: p.municipio,
    valorEntrou: p.valorEntrouEstado,
    saldoPendente: p.saldoPendente,
    diasNoEstado: p.diasNoEstado,
  }));
}

// ── M4: Cota anual da LOA (piso ASPS de 50% para saúde) ────────────────────

function isEmendaIndividual(eo: any, tracking: any): boolean {
  const mod = tracking?.modalidade;
  if (mod) return mod === 'individual' || mod === 'pix';
  const tipo = normalizeText(eo?.tipo_emenda);
  return tipo === '' || tipo.includes('INDIVIDUAL') || tipo.includes('RP6') || tipo.includes('PIX');
}

export async function getLoaCota(ano: number): Promise<LoaCotaResumo> {
  await requireTabAccess('emendas', { isAction: true });
  const anoN = Number(ano) || new Date().getFullYear() + 1;
  const admin = createAdminClient();
  const [cotaRes, eoRes] = await Promise.all([
    admin.from('emenda_loa_cotas').select('ano, teto_total, piso_saude_pct').eq('ano', anoN).maybeSingle(),
    admin.from('emendas_orcamentarias').select('id').eq('ano', anoN).limit(2000),
  ]);
  const cota: any = cotaRes.error ? null : cotaRes.data;
  const ids = (eoRes.data ?? []).map((r: any) => r.id as number);
  const bundles = ids.length > 0 ? await loadEmendaBundlesV3(ids) : [];

  let indicadoSaude = 0;
  let indicadoDemais = 0;
  for (const b of bundles) {
    if (!isEmendaIndividual(b.eo, b.tracking)) continue;
    const v = valorIndicadoEmenda(b.eo, b.tracking);
    if (isSaudeEmenda(b.eo, b.tracking, b.allocations)) indicadoSaude += v;
    else indicadoDemais += v;
  }

  const teto = num(cota?.teto_total);
  const pisoPct =
    cota?.piso_saude_pct !== null && cota?.piso_saude_pct !== undefined ? num(cota.piso_saude_pct) : 50;
  const minimoSaude = Number(((teto * pisoPct) / 100).toFixed(2));
  const indicadoTotal = indicadoSaude + indicadoDemais;
  const faltaSaudeParaMinimo = Math.max(0, minimoSaude - indicadoSaude);
  const saldoLivreDemais = Math.max(0, teto - Math.max(minimoSaude, indicadoSaude) - indicadoDemais);
  const pct = (v: number) => (teto > 0 ? Number(((v / teto) * 100).toFixed(2)) : 0);
  const r2 = (v: number) => Number(v.toFixed(2));

  return {
    ano: anoN,
    teto,
    indicadoSaude: r2(indicadoSaude),
    indicadoDemais: r2(indicadoDemais),
    indicadoTotal: r2(indicadoTotal),
    minimoSaude,
    faltaSaudeParaMinimo: r2(faltaSaudeParaMinimo),
    saldoLivreDemais: r2(saldoLivreDemais),
    saldoTotal: r2(Math.max(0, teto - indicadoTotal)),
    percentualSaude: pct(indicadoSaude),
    percentualDemais: pct(indicadoDemais),
    percentualUtilizado: pct(indicadoTotal),
    configurado: Boolean(cota),
  };
}

export async function upsertLoaCota(ano: number, tetoTotal: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const { userId, email } = await requireTabAccess('emendas', { isAction: true });
    const anoN = Number(ano);
    if (!Number.isInteger(anoN) || anoN < 2015 || anoN > 2040) {
      return { ok: false, error: 'Ano inválido (2015 a 2040).' };
    }
    const teto = cleanMoney(tetoTotal);
    if (teto === null) return { ok: false, error: 'Informe um teto válido.' };
    const admin = createAdminClient();
    const { error } = await admin
      .from('emenda_loa_cotas')
      .upsert(
        { ano: anoN, teto_total: teto, updated_by: userId, updated_at: new Date().toISOString() },
        { onConflict: 'ano' },
      );
    if (error) return { ok: false, error: error.message };
    await logSecurityAudit({
      actorId: userId,
      actorEmail: email,
      action: 'EMENDA_LOA_COTA_UPSERT',
      resourceType: 'emenda_loa_cotas',
      resourceId: anoN,
      metadata: { teto },
    });
    revalidateEmendasAll();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Falha ao salvar a cota da LOA.' };
  }
}

// ── M4: Demanda (pedido de emenda) -> pré-indicação (idempotente) ──────────

export async function aprovarDemandaParaEmenda(
  demandaId: string,
): Promise<{ ok: boolean; emendaId?: string; error?: string }> {
  try {
    const { userId, email } = await requireTabAccess('emendas', { isAction: true });
    const did = Number(demandaId);
    if (!Number.isInteger(did) || did <= 0) return { ok: false, error: 'Demanda inválida.' };

    const admin = createAdminClient();
    const { data: dem, error: demErr } = await admin
      .from('demands')
      .select(
        'id, title, description, requester_name, demand_type, status, sector, stakeholder_id, municipality_ibge, estimated_value, presence_id, emenda_id',
      )
      .eq('id', did)
      .maybeSingle();
    if (demErr) return { ok: false, error: demErr.message };
    if (!dem) return { ok: false, error: 'Demanda não encontrada.' };
    if (dem.demand_type !== 'pedido_emenda') {
      return { ok: false, error: 'Apenas demandas do tipo "pedido de emenda" viram pré-indicação.' };
    }

    // Idempotência: demanda já vinculada ou já origem de uma emenda
    if (dem.emenda_id) return { ok: true, emendaId: String(dem.emenda_id) };
    const { data: jaTrack } = await admin
      .from('emenda_tracking')
      .select('emenda_id')
      .eq('origin_demand_id', did)
      .limit(1);
    if (jaTrack && jaTrack.length > 0) {
      await admin.from('demands').update({ emenda_id: jaTrack[0].emenda_id }).eq('id', did);
      return { ok: true, emendaId: String(jaTrack[0].emenda_id) };
    }

    const ano = new Date().getFullYear() + 1; // próxima LOA
    const codigo = `PRE-${ano}-D${did}`;
    const { data: existente } = await admin
      .from('emendas_orcamentarias')
      .select('id')
      .eq('codigo_emenda', codigo)
      .maybeSingle();

    let stk: any = null;
    if (dem.stakeholder_id) {
      const { data } = await admin
        .from('stakeholders')
        .select('id, name, type, sub_type, cnpj, municipality_ibge')
        .eq('id', dem.stakeholder_id)
        .maybeSingle();
      stk = data ?? null;
    }
    let mun: { id: number; ibge_code: string; name: string } | null = null;
    const munIbge = dem.municipality_ibge ?? stk?.municipality_ibge ?? null;
    if (munIbge) {
      const { data } = await admin
        .from('ceara_municipalities')
        .select('id, ibge_code, name')
        .eq('ibge_code', munIbge)
        .maybeSingle();
      mun = data ?? null;
    }

    const valor = cleanMoney(dem.estimated_value);
    const titulo = String(dem.title ?? 'Pré-indicação de emenda').trim().slice(0, 300);
    const sector = dem.sector && ALLOWED_SECTORS.has(dem.sector) ? dem.sector : null;
    const paraEntidade = Boolean(stk && stk.type !== 'prefeitura');

    let emendaId: number;
    if (existente?.id) {
      emendaId = existente.id;
    } else {
      const { data: eoRow, error: eoErr } = await admin
        .from('emendas_orcamentarias')
        .insert({
          ano,
          casa: 'SF',
          mandate_cycle: 'senado_2027_2035',
          source_origin: 'gabinete_manual',
          codigo_emenda: codigo,
          tipo_emenda: 'Emenda Individual - Pré-indicação (Gabinete)',
          nome_autor: 'LUIZIANNE LINS',
          descricao: titulo,
          esfera_destino_oficial: 'municipal',
          valor_dotacao: valor ?? 0,
          valor_empenhado: 0,
          valor_pago: 0,
          valor_pago_total: 0,
          uf: 'CE',
        })
        .select('id')
        .single();
      if (eoErr || !eoRow) return { ok: false, error: eoErr?.message ?? 'Falha ao criar pré-indicação.' };
      emendaId = eoRow.id;
    }

    const notas = [
      `Pré-indicação originada da demanda #${did}.`,
      dem.requester_name ? `Solicitante: ${dem.requester_name}.` : null,
      stk?.cnpj ? `CNPJ: ${stk.cnpj}.` : null,
      dem.presence_id ? `Reunião de origem: registro de presença #${dem.presence_id}.` : null,
    ]
      .filter(Boolean)
      .join(' ');

    const { error: trErr } = await admin.from('emenda_tracking').upsert(
      {
        emenda_id: emendaId,
        codigo_emenda: codigo,
        autoria_vinculo: 'individual_luizianne',
        valor_cota_luizianne: valor,
        objeto_titulo: titulo,
        objeto_detalhado: dem.description?.trim().slice(0, 3000) || null,
        rota_recurso: paraEntidade ? 'direto_entidade' : 'direto_municipio',
        stakeholder_id: stk?.id ?? null,
        real_municipality_id: mun?.id ?? null,
        real_municipality_ibge: mun?.ibge_code ?? null,
        real_municipality_name: mun?.name ?? null,
        sector,
        modalidade: 'individual',
        origin_demand_id: did,
        origem_presence_id: dem.presence_id ?? null,
        pre_indicacao: true,
        execution_stage: 'indicada',
        tracking_notes: notas,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'emenda_id' },
    );
    if (trErr) return { ok: false, error: trErr.message };

    const { count: allocCount } = await admin
      .from('emenda_allocations')
      .select('id', { count: 'exact', head: true })
      .eq('emenda_id', emendaId);
    if (!allocCount && (mun || stk)) {
      await admin.from('emenda_allocations').insert({
        emenda_id: emendaId,
        position_order: 1,
        tipo_destinacao: paraEntidade ? 'repasse_entidade' : 'repasse_municipio',
        municipality_id: mun?.id ?? null,
        municipality_ibge: mun?.ibge_code ?? null,
        municipality_name: mun?.name ?? null,
        stakeholder_id: stk?.id ?? null,
        entidade_nome: stk?.name ?? (mun ? `Município de ${mun.name}` : null),
        entidade_cnpj: stk?.cnpj ?? null,
        entidade_tipo:
          stk?.sub_type && ALLOWED_ENTITY_TYPES.has(stk.sub_type)
            ? stk.sub_type
            : paraEntidade
              ? 'outro'
              : 'prefeitura',
        objeto_especifico: titulo,
        sector,
        valor_indicado: valor,
        execution_stage: 'indicada',
        origin_demand_id: did,
        updated_by: userId,
      });
    }

    await admin
      .from('demands')
      .update({ emenda_id: emendaId, status: 'emenda_alocada', updated_at: new Date().toISOString() })
      .eq('id', did);

    await logSecurityAudit({
      actorId: userId,
      actorEmail: email,
      action: 'EMENDA_PRE_INDICACAO_FROM_DEMAND',
      resourceType: 'emendas_orcamentarias',
      resourceId: emendaId,
      metadata: { demandaId: did, codigo, valor },
    });
    revalidateEmendasAll();
    return { ok: true, emendaId: String(emendaId) };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Falha ao aprovar a demanda.' };
  }
}

// ── M4: Importação de planilha (insere novas / atualiza existentes por código) ──

export async function importEmendasPlanilha(
  rows: PlanilhaEmendaRow[],
): Promise<{ ok: boolean; inseridas: number; atualizadas: number; erros: string[] }> {
  const erros: string[] = [];
  let inseridas = 0;
  let atualizadas = 0;
  try {
    const { userId, email } = await requireTabAccess('emendas', { isAction: true });
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ok: false, inseridas, atualizadas, erros: ['Nenhuma linha válida encontrada na planilha.'] };
    }
    if (rows.length > 500) {
      return { ok: false, inseridas, atualizadas, erros: ['Limite máximo de 500 linhas por importação.'] };
    }

    const admin = createAdminClient();
    const { data: muns } = await admin.from('ceara_municipalities').select('ibge_code, name');
    const munMap = new Map<string, string>();
    for (const m of muns ?? []) munMap.set(normalizeText(m.name), m.ibge_code);

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const linha = i + 2; // linha 1 = cabeçalho
      try {
        const objeto = String(row.objeto ?? '').trim();
        if (!objeto) {
          erros.push(`Linha ${linha}: objeto vazio.`);
          continue;
        }
        const valorIndicado = cleanMoney(row.valorIndicado);
        if (!valorIndicado || valorIndicado <= 0) {
          erros.push(`Linha ${linha}: valor indicado inválido.`);
          continue;
        }
        if (row.autoriaVinculo && !ALLOWED_AUTORIA.has(row.autoriaVinculo)) {
          erros.push(`Linha ${linha}: autoria "${row.autoriaVinculo}" não é de origem/apoio da Luizianne — ignorada.`);
          continue;
        }
        const codigo = row.codigoEmenda?.trim().slice(0, 40) || null;
        const emp = cleanMoney(row.valorEmpenhado);
        const pago = cleanMoney(row.valorPago);

        if (codigo) {
          const { data: existente } = await admin
            .from('emendas_orcamentarias')
            .select('id, nome_autor')
            .eq('codigo_emenda', codigo)
            .maybeSingle();
          if (existente) {
            if (!isOrigemLuizianne(existente)) {
              erros.push(`Linha ${linha}: emenda ${codigo} não é de autoria da Luizianne — ignorada.`);
              continue;
            }
            const patchEo: Record<string, any> = { updated_at: new Date().toISOString() };
            if (emp !== null) patchEo.valor_empenhado = emp;
            if (pago !== null) {
              patchEo.valor_pago = pago;
              patchEo.valor_pago_total = pago;
            }
            if (row.numeroEmenda) patchEo.numero_emenda = row.numeroEmenda.trim().slice(0, 40);
            if (row.orgaoOrcamentario) patchEo.orgao_orcamentario = row.orgaoOrcamentario.trim().slice(0, 180);
            const { error: upErr } = await admin.from('emendas_orcamentarias').update(patchEo).eq('id', existente.id);
            if (upErr) {
              erros.push(`Linha ${linha}: ${upErr.message}`);
              continue;
            }
            const trackPatch: Record<string, any> = {
              emenda_id: existente.id,
              valor_cota_luizianne: valorIndicado,
              objeto_titulo: objeto.slice(0, 300),
              updated_by: userId,
              updated_at: new Date().toISOString(),
            };
            if (row.setor && ALLOWED_SECTORS.has(row.setor)) trackPatch.sector = row.setor;
            if (row.orgaoEstadual) trackPatch.orgao_estadual = row.orgaoEstadual.trim().slice(0, 180);
            const { error: trErr } = await admin.from('emenda_tracking').upsert(trackPatch, { onConflict: 'emenda_id' });
            if (trErr) {
              erros.push(`Linha ${linha}: ${trErr.message}`);
              continue;
            }
            atualizadas++;
            continue;
          }
        }

        const munKey = row.municipio ? normalizeText(row.municipio).replace(/\s*-\s*CE$/, '').trim() : '';
        const ibge = munKey ? munMap.get(munKey) ?? null : null;
        if (munKey && !ibge) {
          erros.push(`Linha ${linha}: município "${row.municipio}" não encontrado no Ceará (emenda criada sem município).`);
        }
        const rota =
          row.rotaRecurso && ALLOWED_ROTAS.has(row.rotaRecurso)
            ? row.rotaRecurso
            : row.orgaoEstadual
              ? 'via_governo_estado'
              : row.entidadeNome
                ? 'direto_entidade'
                : 'direto_municipio';

        await createManualEmendaAction({
          ano: Number(row.ano) || new Date().getFullYear(),
          codigo_emenda: codigo,
          numero_emenda: row.numeroEmenda ?? null,
          autoria_vinculo: row.autoriaVinculo || 'individual_luizianne',
          modalidade: row.modalidade || 'individual',
          sector: row.setor || null,
          orgao_orcamentario: row.orgaoOrcamentario || null,
          objeto_titulo: objeto,
          rota_recurso: rota,
          orgao_estadual: row.orgaoEstadual || null,
          valor_cota_luizianne: valorIndicado,
          valor_empenhado: emp ?? 0,
          valor_pago: pago ?? 0,
          allocations:
            ibge || row.entidadeNome
              ? [
                  {
                    tipo_destinacao: row.entidadeNome ? 'repasse_entidade' : 'repasse_municipio',
                    municipality_ibge: ibge,
                    entidade_nome: row.entidadeNome || null,
                    entidade_cnpj: row.entidadeCnpj || null,
                    valor_indicado: valorIndicado,
                    valor_empenhado: emp,
                    valor_repassado_pago: pago,
                  },
                ]
              : [],
        });
        inseridas++;
      } catch (e: any) {
        erros.push(`Linha ${linha}: ${e?.message ?? 'erro desconhecido'}`);
      }
    }

    await logSecurityAudit({
      actorId: userId,
      actorEmail: email,
      action: 'EMENDA_PLANILHA_IMPORT',
      resourceType: 'emendas_orcamentarias',
      metadata: { total: rows.length, inseridas, atualizadas, erros: erros.length },
    });
    revalidateEmendasAll();
    return { ok: inseridas + atualizadas > 0 || erros.length === 0, inseridas, atualizadas, erros };
  } catch (e: any) {
    erros.push(e?.message ?? 'Falha na importação.');
    return { ok: false, inseridas, atualizadas, erros };
  }
}

// ── E2: Mapa de equilíbrio territorial (votos 2026 x recursos destinados) ──

export async function getMapaEquilibrioTerritorial(): Promise<EquilibrioMunicipio[]> {
  await requireTabAccess('emendas', { isAction: true });
  const admin = createAdminClient();
  const [munRes, bundles, demRes] = await Promise.all([
    admin
      .from('ceara_municipalities')
      .select('ibge_code, name, macro_region, population, votes_senado_2026, pct_senado_2026')
      .order('name'),
    loadEmendaBundlesV3(),
    admin
      .from('demands')
      .select('id, municipality_ibge, status, emenda_id')
      .eq('demand_type', 'pedido_emenda')
      .not('municipality_ibge', 'is', null)
      .limit(10000),
  ]);
  if (munRes.error) throw new Error(munRes.error.message);

  const destinado = new Map<string, { total: number; pago: number; emendas: Set<number> }>();
  const add = (ibge: string | null | undefined, valor: number, pago: number, emendaId: number) => {
    if (!ibge) return;
    const cur = destinado.get(ibge) ?? { total: 0, pago: 0, emendas: new Set<number>() };
    cur.total += valor;
    cur.pago += pago;
    cur.emendas.add(emendaId);
    destinado.set(ibge, cur);
  };

  for (const b of bundles) {
    const comMun = b.allocations.filter((a) => a.municipality_ibge);
    if (comMun.length > 0) {
      for (const a of comMun) {
        add(
          a.municipality_ibge,
          num(a.valor_indicado ?? valorIndicadoEmenda(b.eo, b.tracking)),
          num(a.valor_repassado_pago),
          b.eo.id,
        );
      }
    } else if (b.tracking?.real_municipality_ibge) {
      add(b.tracking.real_municipality_ibge, valorIndicadoEmenda(b.eo, b.tracking), valorPagoEmenda(b.eo), b.eo.id);
    }
  }

  const pedidos = new Map<string, number>();
  for (const d of demRes.data ?? []) {
    if (DEMANDA_STATUS_FECHADOS.includes(d.status) || d.emenda_id) continue;
    pedidos.set(d.municipality_ibge, (pedidos.get(d.municipality_ibge) ?? 0) + 1);
  }

  return (munRes.data ?? []).map((m: any) => {
    const d = destinado.get(m.ibge_code);
    const votos = num(m.votes_senado_2026);
    const total = Number((d?.total ?? 0).toFixed(2));
    return {
      ibge: m.ibge_code,
      nome: m.name,
      macroRegiao: m.macro_region ?? null,
      populacao: m.population ?? null,
      votos2026: votos,
      pctVotos2026:
        m.pct_senado_2026 !== null && m.pct_senado_2026 !== undefined ? num(m.pct_senado_2026) : null,
      totalDestinado: total,
      totalPago: Number((d?.pago ?? 0).toFixed(2)),
      emendasCount: d?.emendas.size ?? 0,
      pedidosEmendaAbertos: pedidos.get(m.ibge_code) ?? 0,
      destinadoPorVoto: votos > 0 ? Number((total / votos).toFixed(2)) : null,
    };
  });
}

// ── E3: Detalhamento de saúde ──────────────────────────────────────────────

export async function updateEmendaSaude(
  emendaId: string,
  input: { subclasse: SaudeSubclasse | null; cnes: string | null; portariaGmMs: string | null },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { userId, email } = await requireTabAccess('emendas', { isAction: true });
    const id = toEmendaIdNumber(emendaId);
    if (!id) return { ok: false, error: 'Emenda inválida.' };
    if (input.subclasse && !ALLOWED_SAUDE_SUBCLASSES.has(input.subclasse)) {
      return { ok: false, error: 'Subclasse de saúde inválida.' };
    }
    const cnes = input.cnes ? String(input.cnes).replace(/\D/g, '') : '';
    if (cnes && cnes.length !== 7) return { ok: false, error: 'O CNES deve ter 7 dígitos.' };
    if (!(await assertEmendaLuizianne(id))) return { ok: false, error: 'Emenda não encontrada.' };

    const patch: Record<string, any> = {
      emenda_id: id,
      saude_subclasse: input.subclasse ?? null,
      cnes: cnes || null,
      portaria_gm_ms: input.portariaGmMs?.trim().slice(0, 120) || null,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };
    if (input.subclasse) patch.sector = 'saude';
    const admin = createAdminClient();
    const { error } = await admin.from('emenda_tracking').upsert(patch, { onConflict: 'emenda_id' });
    if (error) return { ok: false, error: error.message };

    await logSecurityAudit({
      actorId: userId,
      actorEmail: email,
      action: 'EMENDA_SAUDE_UPDATE',
      resourceType: 'emenda_tracking',
      resourceId: id,
      metadata: { subclasse: input.subclasse, cnes: cnes || null },
    });
    revalidateEmendasAll();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Falha ao salvar dados de saúde.' };
  }
}

// ── E4: Linha do tempo (6 marcos) ──────────────────────────────────────────

export async function getEmendaTimeline(emendaId: string): Promise<TimelineMarco[]> {
  await requireTabAccess('emendas', { isAction: true });
  const id = toEmendaIdNumber(emendaId);
  if (!id) return [];
  const [b] = await loadEmendaBundlesV3([id]);
  if (!b) return [];
  const { eo, tracking } = b;
  const admin = createAdminClient();

  // 1. Pedido presencial
  let pedido: TimelineMarco = {
    marco: 'pedido_presencial',
    titulo: 'Pedido presencial',
    status: 'nao_aplica',
    data: null,
    detalhe: 'Emenda sem demanda de origem registrada.',
  };
  const demandId =
    tracking?.origin_demand_id ?? b.allocations.find((a) => a.origin_demand_id)?.origin_demand_id ?? null;
  if (demandId) {
    const { data: dem } = await admin
      .from('demands')
      .select('id, title, requester_name, created_at, presence_id')
      .eq('id', demandId)
      .maybeSingle();
    let dataPedido: string | null = dem?.created_at ? String(dem.created_at).slice(0, 10) : null;
    const presenceId = tracking?.origem_presence_id ?? dem?.presence_id ?? null;
    let local: string | null = null;
    if (presenceId) {
      const { data: pr } = await admin
        .from('presence_records')
        .select('id, date, location, title')
        .eq('id', presenceId)
        .maybeSingle();
      if (pr?.date) dataPedido = String(pr.date).slice(0, 10);
      local =
        pr?.title ?? (pr?.location ? `Gabinete ${pr.location === 'brasilia' ? 'Brasília' : 'Fortaleza'}` : null);
    }
    pedido = {
      marco: 'pedido_presencial',
      titulo: 'Pedido presencial',
      status: 'concluido',
      data: dataPedido,
      detalhe:
        [dem?.title, dem?.requester_name ? `Solicitante: ${dem.requester_name}` : null, local]
          .filter(Boolean)
          .join(' · ') || `Demanda #${demandId}`,
    };
  }

  // 2. Indicação na LOA
  const indicacao: TimelineMarco = {
    marco: 'indicacao_loa',
    titulo: 'Indicação na LOA',
    status: tracking?.pre_indicacao && !eo.numero_emenda ? 'pendente' : 'concluido',
    data: eo.created_at ? String(eo.created_at).slice(0, 10) : null,
    detalhe: [
      eo.codigo_emenda ? `Emenda ${eo.codigo_emenda}` : null,
      tracking?.numero_oficio_indicacao ? `Ofício ${tracking.numero_oficio_indicacao}` : null,
      `LOA ${eo.ano}`,
      `${formatBRL(valorIndicadoEmenda(eo, tracking))} indicados`,
    ]
      .filter(Boolean)
      .join(' · '),
  };

  // 3. Empenho
  const docsEmpenho = b.documentos.filter((d) => d.fase === 'empenho');
  const empenhado = num(eo.valor_empenhado) || docsEmpenho.reduce((s, d) => s + num(d.valor), 0);
  const empenho: TimelineMarco = {
    marco: 'empenho',
    titulo: 'Empenho',
    status: empenhado > 0 || docsEmpenho.length > 0 ? 'concluido' : 'pendente',
    data: cleanDate(docsEmpenho.find((d) => d.data_documento)?.data_documento),
    detalhe:
      empenhado > 0 || docsEmpenho.length > 0
        ? [
            docsEmpenho[0]?.codigo_documento ? `NE ${docsEmpenho[0].codigo_documento}` : null,
            `${formatBRL(empenhado)} empenhados`,
          ]
            .filter(Boolean)
            .join(' · ')
        : 'Aguardando empenho.',
  };

  // 4. OB paga
  const docsPag = b.documentos.filter((d) => d.fase === 'pagamento');
  const pago = valorPagoEmenda(eo) || docsPag.reduce((s, d) => s + num(d.valor), 0);
  const ob: TimelineMarco = {
    marco: 'ob_paga',
    titulo: 'Ordem bancária paga',
    status: pago > 0 || docsPag.length > 0 ? 'concluido' : 'pendente',
    data: cleanDate(docsPag.find((d) => d.data_documento)?.data_documento),
    detalhe:
      pago > 0 || docsPag.length > 0
        ? [
            docsPag[0]?.codigo_documento ? `OB ${docsPag[0].codigo_documento}` : null,
            docsPag[0]?.nome_favorecido ? `Favorecido: ${docsPag[0].nome_favorecido}` : null,
            `${formatBRL(pago)} pagos`,
          ]
            .filter(Boolean)
            .join(' · ')
        : 'Aguardando pagamento federal.',
  };

  // 5. Repasse estadual
  const ponte = computePonteEstado(b, todayIso());
  let repasse: TimelineMarco;
  if (!ponte) {
    repasse = {
      marco: 'repasse_estadual',
      titulo: 'Repasse do Estado',
      status: 'nao_aplica',
      data: null,
      detalhe: 'Recurso não transita pelo Governo do Estado.',
    };
  } else {
    const ultimaParcela = [...b.parcelas]
      .sort((x, y) => String(x.data_pagamento).localeCompare(String(y.data_pagamento)))
      .pop();
    const quitado = ponte.saldoPendente <= 0.01;
    repasse = {
      marco: 'repasse_estadual',
      titulo: 'Repasse do Estado',
      status: quitado ? 'concluido' : 'pendente',
      data: quitado ? cleanDate(ultimaParcela?.data_pagamento) : null,
      detalhe: quitado
        ? `${formatBRL(ponte.valorRepassado)} repassados${ponte.orgaoEstadual ? ` por ${ponte.orgaoEstadual}` : ''}`
        : `${formatBRL(ponte.saldoPendente)} ainda no Estado${
            ponte.diasNoEstado !== null ? ` há ${ponte.diasNoEstado} dia(s)` : ''
          }`,
    };
  }

  // 6. Entregue
  const entregaAlloc = b.allocations.find((a) => a.execution_stage === 'entregue_inaugurado');
  const entregue = tracking?.execution_stage === 'entregue_inaugurado' || Boolean(entregaAlloc);
  const entrega: TimelineMarco = {
    marco: 'entregue',
    titulo: 'Entregue / inaugurado',
    status: entregue ? 'concluido' : 'pendente',
    data: cleanDate(tracking?.delivered_at ?? entregaAlloc?.delivered_at),
    detalhe: entregue
      ? (tracking?.delivery_description ?? entregaAlloc?.delivery_description ?? 'Entrega registrada.')
      : tracking?.bottleneck_reason
        ? `Pendência: ${tracking.bottleneck_reason}`
        : 'Em andamento.',
  };

  return [pedido, indicacao, empenho, ob, repasse, entrega];
}

// ── E1: Extrato institucional (sem notas internas/confidenciais) ───────────

export async function getExtratoInstitucional(filtro: {
  tipo: 'municipio' | 'entidade';
  id: string;
}): Promise<ExtratoInstitucional> {
  await requireTabAccess('emendas', { isAction: true });
  const admin = createAdminClient();
  const tipo: 'municipio' | 'entidade' = filtro.tipo === 'entidade' ? 'entidade' : 'municipio';

  let titulo = '';
  let subtitulo: string | null = null;
  let cnpj: string | null = null;
  let municipio: string | null = null;
  let stakeholderId: number | null = null;
  let ibge: string | null = null;

  if (tipo === 'municipio') {
    const { data: mun } = await admin
      .from('ceara_municipalities')
      .select('ibge_code, name, macro_region')
      .eq('ibge_code', String(filtro.id).trim())
      .maybeSingle();
    if (!mun) throw new Error('Município não encontrado.');
    ibge = mun.ibge_code;
    titulo = `Município de ${mun.name}`;
    subtitulo = mun.macro_region ? `Macrorregião ${mun.macro_region}` : null;
    municipio = mun.name;
  } else {
    stakeholderId = Number(filtro.id);
    if (!Number.isInteger(stakeholderId) || stakeholderId <= 0) throw new Error('Entidade inválida.');
    const { data: stk } = await admin
      .from('stakeholders')
      .select('id, name, short_name, cnpj, municipality_name')
      .eq('id', stakeholderId)
      .maybeSingle();
    if (!stk) throw new Error('Entidade não encontrada.');
    titulo = stk.name;
    subtitulo = stk.short_name ?? null;
    cnpj = stk.cnpj ?? null;
    municipio = stk.municipality_name ?? null;
  }

  const bundles = await loadEmendaBundlesV3();
  const linhas: ExtratoLinha[] = [];
  for (const b of bundles) {
    const allocs = b.allocations.filter((a) =>
      tipo === 'municipio' ? a.municipality_ibge === ibge : Number(a.stakeholder_id) === stakeholderId,
    );
    let valorIndicado = 0;
    let valorPago = 0;
    let entregas: string[] = [];
    if (allocs.length > 0) {
      valorIndicado = allocs.reduce((s, a) => s + num(a.valor_indicado), 0);
      valorPago = allocs.reduce((s, a) => s + num(a.valor_repassado_pago), 0);
      entregas = allocs
        .filter((a) => a.execution_stage === 'entregue_inaugurado')
        .map((a) => a.delivery_description ?? a.objeto_especifico ?? 'Entrega concluída');
    } else if (b.allocations.length === 0) {
      const match =
        tipo === 'municipio'
          ? b.tracking?.real_municipality_ibge === ibge
          : Number(b.tracking?.stakeholder_id) === stakeholderId;
      if (!match) continue;
      valorIndicado = valorIndicadoEmenda(b.eo, b.tracking);
      valorPago = valorPagoEmenda(b.eo);
      if (b.tracking?.execution_stage === 'entregue_inaugurado') {
        entregas = [b.tracking?.delivery_description ?? 'Entrega concluída'];
      }
    } else {
      continue;
    }
    linhas.push({
      emendaId: String(b.eo.id),
      codigoEmenda: b.eo.codigo_emenda ?? null,
      ano: num(b.eo.ano),
      objeto: b.tracking?.objeto_titulo ?? b.eo.descricao ?? null,
      valorIndicado: Number(valorIndicado.toFixed(2)),
      valorPago: Number(valorPago.toFixed(2)),
      entregasConcluidas: entregas.length,
      entregas,
    });
  }
  linhas.sort((a, b) => b.ano - a.ano || b.valorIndicado - a.valorIndicado);

  return {
    tipo,
    id: String(filtro.id),
    titulo,
    subtitulo,
    cnpj,
    municipio,
    geradoEm: new Date().toISOString(),
    totalIndicado: Number(linhas.reduce((s, l) => s + l.valorIndicado, 0).toFixed(2)),
    totalPago: Number(linhas.reduce((s, l) => s + l.valorPago, 0).toFixed(2)),
    totalEntregas: linhas.reduce((s, l) => s + l.entregasConcluidas, 0),
    linhas,
  };
}
