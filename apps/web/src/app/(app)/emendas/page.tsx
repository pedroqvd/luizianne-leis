import { createAdminClient } from '@/lib/supabase/admin';
import { requireTabAccess } from '@/lib/auth-guard';
import { normalizeProtectedAttachmentList } from '@/lib/storage-security';
import { EmendasClient } from './EmendasClient';

export const dynamic = 'force-dynamic';

export default async function EmendasPage({
  searchParams,
}: {
  searchParams?: { search?: string; municipio?: string; ano?: string; etapa?: string };
}) {
  const { isAdmin } = await requireTabAccess('emendas');

  const admin = createAdminClient();
  const [
    { data: emendas },
    { data: tracking },
    { data: stakeholders },
    { data: municipalities },
    { data: demands },
  ] = await Promise.all([
    admin
      .from('emendas_orcamentarias')
      .select(
        'id, ano, codigo_emenda, numero_emenda, tipo_emenda, descricao, descricao_funcao, valor_dotacao, valor_empenhado, valor_pago, orgao_orcamentario, municipio, uf, situacao',
      )
      .order('ano', { ascending: false })
      .order('valor_dotacao', { ascending: false, nullsFirst: false })
      .limit(3000),
    admin.from('emenda_tracking').select('*'),
    admin
      .from('stakeholders')
      .select('id, name, short_name, type, municipality_ibge')
      .eq('active', true)
      .order('name'),
    admin.from('ceara_municipalities').select('ibge_code, name').order('name'),
    admin
      .from('demands')
      .select('id, title, municipality_ibge, stakeholder_id')
      .eq('demand_type', 'pedido_emenda')
      .order('created_at', { ascending: false })
      .limit(600),
  ]);

  const trackMap = new Map<number, any>();
  for (const t of tracking ?? []) {
    trackMap.set(t.emenda_id, {
      ...t,
      evidence_urls: normalizeProtectedAttachmentList(t.evidence_urls, 8),
      confidential_notes: isAdmin ? t.confidential_notes : null,
    });
  }

  const rows = (emendas ?? []).map((e: any) => ({
    ...e,
    tracking: trackMap.get(e.id) ?? null,
  }));

  return (
    <EmendasClient
      rows={rows}
      stakeholders={stakeholders ?? []}
      municipalities={municipalities ?? []}
      demands={demands ?? []}
      initialSearch={searchParams?.search ?? ''}
      initialMunicipioIbge={searchParams?.municipio ?? ''}
      initialYear={searchParams?.ano ?? ''}
      initialStage={searchParams?.etapa ?? ''}
    />
  );
}
