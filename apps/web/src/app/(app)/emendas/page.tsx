import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess } from '@/lib/auth-guard';
import { normalizeProtectedAttachmentList } from '@/lib/storage-security';
import { EmendasClient } from './EmendasClient';

export const dynamic = 'force-dynamic';

export default async function EmendasPage({
  searchParams,
}: {
  searchParams?: {
    search?: string;
    municipio?: string;
    ano?: string;
    etapa?: string;
    aba?: string;
  };
}) {
  const { isAdmin } = await requireTabAccess('emendas');

  const admin = createAdminClient();
  const [
    emendasExtRes,
    { data: tracking },
    allocRes,
    docsRes,
    { data: stakeholders },
    { data: municipalities },
    { data: demands },
  ] = await Promise.all([
    admin
      .from('emendas_orcamentarias')
      .select(
        'id, ano, casa, mandate_cycle, source_origin, codigo_emenda, numero_emenda, tipo_emenda, nome_autor, funcao, descricao_funcao, subfuncao, descricao_subfuncao, descricao, localidade_gasto, esfera_destino_oficial, valor_dotacao, valor_empenhado, valor_liquidado, valor_pago, valor_resto_pago, valor_pago_total, orgao_orcamentario, unidade_gestora, acao_orcamentaria, favorecido_principal_nome, favorecido_principal_cnpj, municipio, uf, situacao',
      )
      .order('ano', { ascending: false })
      .order('valor_dotacao', { ascending: false, nullsFirst: false })
      .limit(3000),
    admin.from('emenda_tracking').select('*'),
    admin
      .from('emenda_allocations')
      .select('*')
      .order('position_order', { ascending: true })
      .limit(10000),
    admin
      .from('emenda_documentos')
      .select(
        'id, emenda_id, codigo_documento, fase, data_documento, valor, cnpj_favorecido, nome_favorecido, tipo_favorecido, orgao_superior, acao_orcamentaria, observacao',
      )
      .order('data_documento', { ascending: false })
      .limit(10000),
    admin
      .from('stakeholders')
      .select('id, name, short_name, type, sub_type, cnpj, municipality_ibge')
      .eq('active', true)
      .order('name'),
    admin.from('ceara_municipalities').select('ibge_code, name').order('name'),
    admin
      .from('demands')
      .select('id, title, municipality_ibge, stakeholder_id')
      .order('created_at', { ascending: false })
      .limit(600),
  ]);

  let emendas: any[] = emendasExtRes.data ?? [];
  if (emendasExtRes.error) {
    const fallback = await admin
      .from('emendas_orcamentarias')
      .select(
        'id, ano, codigo_emenda, numero_emenda, tipo_emenda, descricao, descricao_funcao, valor_dotacao, valor_empenhado, valor_pago, orgao_orcamentario, municipio, uf, situacao',
      )
      .order('ano', { ascending: false })
      .order('valor_dotacao', { ascending: false, nullsFirst: false })
      .limit(3000);
    emendas = fallback.data ?? [];
  }

  const trackMap = new Map<number, any>();
  for (const t of tracking ?? []) {
    trackMap.set(t.emenda_id, {
      ...t,
      evidence_urls: normalizeProtectedAttachmentList(t.evidence_urls, 8),
      confidential_notes: isAdmin ? t.confidential_notes : null,
    });
  }

  const allocsByEmenda = new Map<number, any[]>();
  for (const a of allocRes.data ?? []) {
    const list = allocsByEmenda.get(a.emenda_id) ?? [];
    list.push({
      ...a,
      evidence_urls: normalizeProtectedAttachmentList(a.evidence_urls, 6),
    });
    allocsByEmenda.set(a.emenda_id, list);
  }

  const docsByEmenda = new Map<number, any[]>();
  for (const d of docsRes.data ?? []) {
    const list = docsByEmenda.get(d.emenda_id) ?? [];
    list.push(d);
    docsByEmenda.set(d.emenda_id, list);
  }

  const rows = emendas.map((e: any) => ({
    ...e,
    tracking: trackMap.get(e.id) ?? null,
    allocations: allocsByEmenda.get(e.id) ?? [],
    documentos: docsByEmenda.get(e.id) ?? [],
  }));

  return (
    <EmendasClient
      isAdmin={isAdmin}
      rows={rows}
      stakeholders={stakeholders ?? []}
      municipalities={municipalities ?? []}
      demands={demands ?? []}
      initialSearch={searchParams?.search ?? ''}
      initialMunicipioIbge={searchParams?.municipio ?? ''}
      initialYear={searchParams?.ano ?? ''}
      initialStage={searchParams?.etapa ?? ''}
      initialView={searchParams?.aba ?? 'emendas'}
    />
  );
}
