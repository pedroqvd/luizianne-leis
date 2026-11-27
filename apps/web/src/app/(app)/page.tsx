import Link from 'next/link';
import { api } from '@/lib/api';
import { requireTabAccess } from '@/lib/auth-guard';
import { PainelSearchBar } from '@/components/PainelSearchBar';
import { formatCompactBRL, formatDateBR } from '@/lib/utils';
import {
  AlertCircle,
  ArrowUpRight,
  Landmark,
  Clock,
  CheckCircle2,
  MapPin,
  ClipboardList,
  FileSearch,
  DollarSign,
} from 'lucide-react';

export const dynamic = 'force-dynamic';

interface PainelOverviewResponse {
  kpis: {
    municipios_total: number;
    votos_senado_2026_total: number | string;
    prefeituras_aliadas: number;
    instituicoes_parceiras: number;
    demandas_abertas: number;
    demandas_urgentes: number;
    emendas_pagas_historico: number | string;
    camara_proposicoes_acervo: number;
    presencas_registradas: number;
  };
  senado: {
    parlamentar: {
      codigoParlamentar: number | null;
      nome: string;
      status: string;
    };
    mandate: string;
    counts: {
      total_materias: number;
      autorias: number;
      relatorias: number;
      em_tramitacao: number;
      votacoes: number;
      pronunciamentos: number;
      comissoes_ativas: number;
    };
  };
  atencao_imediata: {
    demandas_urgentes: any[];
    emendas_travadas: any[];
    editais_encerrando: any[];
  };
  setores: Array<{
    slug: string;
    label: string;
    total_demands: number;
    urgent_demands: number;
    requested_value: number | string;
    total_emendas: number;
    dotacao_total: number | string;
    pago_total: number | string;
    entregas_concluidas: number;
  }>;
}

const DEFAULT_SECTORS = [
  { slug: 'saude', label: 'Saúde' },
  { slug: 'educacao', label: 'Educação' },
  { slug: 'cultura', label: 'Cultura' },
  { slug: 'direitos_humanos', label: 'Direitos Humanos' },
  { slug: 'mulheres_juventude', label: 'Mulheres & Juventude' },
  { slug: 'agricultura_recursos_hidricos', label: 'Agricultura & Recursos Hídricos' },
  { slug: 'infraestrutura', label: 'Infraestrutura' },
];

export default async function PainelPage() {
  await requireTabAccess('painel');

  let overview: PainelOverviewResponse | null = null;
  try {
    overview = await api<PainelOverviewResponse>('/painel/overview');
  } catch {
    overview = null;
  }

  const kpis = overview?.kpis ?? {
    municipios_total: 184,
    votos_senado_2026_total: 0,
    prefeituras_aliadas: 171,
    instituicoes_parceiras: 20,
    demandas_abertas: 0,
    demandas_urgentes: 0,
    emendas_pagas_historico: 0,
    camara_proposicoes_acervo: 844,
    presencas_registradas: 0,
  };

  const senadoCounts = overview?.senado?.counts ?? {
    total_materias: 0,
    autorias: 0,
    relatorias: 0,
    em_tramitacao: 0,
    votacoes: 0,
    pronunciamentos: 0,
    comissoes_ativas: 0,
  };

  const urgentDemands = overview?.atencao_imediata?.demandas_urgentes ?? [];
  const bottleneckEmendas = overview?.atencao_imediata?.emendas_travadas ?? [];
  const closingEditais = overview?.atencao_imediata?.editais_encerrando ?? [];
  const sectors =
    overview?.setores ??
    DEFAULT_SECTORS.map((s) => ({
      ...s,
      total_demands: 0,
      urgent_demands: 0,
      requested_value: 0,
      total_emendas: 0,
      dotacao_total: 0,
      pago_total: 0,
      entregas_concluidas: 0,
    }));

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* Cabeçalho enxuto + Busca Global Instantânea (Ctrl+K) */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="page-title">Painel do Gabinete</h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Senadora Luizianne Lins (REDE-CE) · Mandato Senado 2027–2035 &amp; Acervo 3 Mandatos Câmara (2015–2027)
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500 tabular">
            <span className="px-2.5 py-1 rounded-md bg-white border border-[#E2E8F0]">
              <strong className="text-slate-900">{kpis.municipios_total}</strong> municípios
            </span>
            <span className="px-2.5 py-1 rounded-md bg-white border border-[#E2E8F0]">
              <strong className="text-slate-900">{kpis.prefeituras_aliadas}</strong> prefeituras aliadas
            </span>
            <span className="px-2.5 py-1 rounded-md bg-white border border-[#E2E8F0]">
              <strong className="text-slate-900">{kpis.instituicoes_parceiras}</strong> instituições
            </span>
          </div>
        </div>

        <PainelSearchBar />
      </div>

      {/* Bloco 1: Atenção Imediata do Gabinete */}
      <section aria-labelledby="heading-atencao">
        <div className="flex items-center justify-between mb-3">
          <h2 id="heading-atencao" className="section-label flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-brand-600" />
            Atenção Imediata do Gabinete
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Coluna 1: Demandas Urgentes / Prazo Próximo */}
          <div className="card-surface flex flex-col">
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-brand-600" />
                <span className="text-xs font-semibold text-slate-900">
                  Demandas Urgentes / Prazo Próximo
                </span>
              </div>
              <span className="text-[11px] font-semibold tabular px-2 py-0.5 rounded bg-brand-50 text-brand-700">
                {kpis.demandas_urgentes}
              </span>
            </div>

            <div className="divide-y divide-slate-100 flex-1">
              {urgentDemands.length === 0 ? (
                <p className="px-4 py-6 text-xs text-slate-400 text-center">
                  Nenhuma demanda cadastrada ainda. Registre em Demandas ou a partir de uma Presença.
                </p>
              ) : (
                urgentDemands.slice(0, 5).map((d: any) => (
                  <Link
                    key={d.id}
                    href={`/demandas?id=${d.id}`}
                    className="block px-4 py-2.5 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-medium text-slate-900 line-clamp-1">{d.title}</p>
                      <span className="shrink-0 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-brand-50 text-brand-700">
                        {d.urgency}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-500">
                      <span className="truncate">
                        {d.stakeholder_name ?? d.municipality_name ?? 'Gabinete'}
                      </span>
                      <span className="tabular shrink-0">
                        {d.due_date
                          ? `Prazo ${formatDateBR(d.due_date)}`
                          : d.estimated_value
                            ? formatCompactBRL(d.estimated_value)
                            : d.sector}
                      </span>
                    </div>
                  </Link>
                ))
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-slate-100 bg-[#FAFAFA] rounded-b-xl">
              <Link
                href="/demandas"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-brand-700"
              >
                Abrir Planilha Executiva de Demandas <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Coluna 2: Emendas com Entrave na Ponta */}
          <div className="card-surface flex flex-col">
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600" />
                <span className="text-xs font-semibold text-slate-900">
                  Emendas com Entrave na Ponta
                </span>
              </div>
              <span className="text-[11px] font-semibold tabular px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                {bottleneckEmendas.length}
              </span>
            </div>

            <div className="divide-y divide-slate-100 flex-1">
              {bottleneckEmendas.length === 0 ? (
                <div className="px-4 py-6 text-center">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 mx-auto mb-1.5" />
                  <p className="text-xs text-slate-500">
                    Nenhuma emenda marcada com entrave técnico ou licitatório.
                  </p>
                </div>
              ) : (
                bottleneckEmendas.slice(0, 5).map((em: any) => (
                  <Link
                    key={em.id}
                    href={`/emendas?search=${encodeURIComponent(em.codigo_emenda ?? '')}`}
                    className="block px-4 py-2.5 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-900 truncate">
                        {em.stakeholder_name ?? em.municipio_name ?? em.codigo_emenda}
                      </span>
                      <span className="text-xs font-semibold tabular text-slate-800">
                        {formatCompactBRL(em.valor_dotacao)}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-700 line-clamp-1 mt-0.5">
                      {em.bottleneck_reason ?? 'Pendência documental / plano de trabalho'}
                    </p>
                  </Link>
                ))
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-slate-100 bg-[#FAFAFA] rounded-b-xl">
              <Link
                href="/emendas"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-brand-700"
              >
                Gerenciar Execução Física das Emendas <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Coluna 3: Editais Federais Encerrando em Breve */}
          <div className="card-surface flex flex-col">
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSearch className="w-4 h-4 text-slate-600" />
                <span className="text-xs font-semibold text-slate-900">
                  Editais Federais Encerrando
                </span>
              </div>
              <span className="text-[11px] font-semibold tabular px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                {closingEditais.length}
              </span>
            </div>

            <div className="divide-y divide-slate-100 flex-1">
              {closingEditais.length === 0 ? (
                <p className="px-4 py-6 text-xs text-slate-400 text-center">
                  Nenhum edital com encerramento nos próximos 30 dias.
                </p>
              ) : (
                closingEditais.slice(0, 5).map((ed: any) => (
                  <Link
                    key={ed.id}
                    href={`/editais/${ed.id}`}
                    className="block px-4 py-2.5 hover:bg-slate-50 transition-colors"
                  >
                    <p className="text-xs font-medium text-slate-900 line-clamp-1">{ed.titulo}</p>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-500">
                      <span className="truncate">
                        {ed.ministerio_sigla ?? ed.ministerio} · {ed.matches_count ?? 0} matches
                      </span>
                      <span className="inline-flex items-center gap-1 tabular shrink-0 text-slate-700">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {formatDateBR(ed.data_encerramento)}
                      </span>
                    </div>
                  </Link>
                ))
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-slate-100 bg-[#FAFAFA] rounded-b-xl">
              <Link
                href="/editais"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-brand-700"
              >
                Ver Radar PNCP &amp; Matchmaking <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Bloco 2: Resumo Rápido da Atuação no Senado + Acervo Histórico */}
      <section aria-labelledby="heading-senado" className="card-surface p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <Landmark className="w-4 h-4 text-brand-600 shrink-0" />
            <div>
              <h2 id="heading-senado" className="text-sm font-semibold text-slate-900">
                Atuação Parlamentar — Senado Federal (2027–2035) &amp; Acervo Câmara
              </h2>
              <p className="text-xs text-slate-500">
                Integração direta com Dados Abertos do Senado Federal e histórico consolidado 2015–2027
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/legislativo?casa=senado" className="btn-secondary text-xs py-1.5 px-3">
              Abrir Senado Federal
            </Link>
            <Link href="/legislativo?casa=camara" className="btn-secondary text-xs py-1.5 px-3">
              Acervo Câmara ({kpis.camara_proposicoes_acervo || 844})
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-4">
          <Link
            href="/legislativo?casa=senado&papel=autoria"
            className="p-3 rounded-lg bg-[#FAFAFA] hover:bg-slate-100/80 border border-slate-200/70 transition-colors"
          >
            <p className="text-[11px] text-slate-500">Autorias Senado</p>
            <p className="text-xl font-semibold text-slate-900 tabular mt-0.5">
              {senadoCounts.autorias}
            </p>
          </Link>
          <Link
            href="/legislativo?casa=senado&papel=relatoria"
            className="p-3 rounded-lg bg-[#FAFAFA] hover:bg-slate-100/80 border border-slate-200/70 transition-colors"
          >
            <p className="text-[11px] text-slate-500">Relatorias Senado</p>
            <p className="text-xl font-semibold text-slate-900 tabular mt-0.5">
              {senadoCounts.relatorias}
            </p>
          </Link>
          <Link
            href="/legislativo?casa=senado"
            className="p-3 rounded-lg bg-[#FAFAFA] hover:bg-slate-100/80 border border-slate-200/70 transition-colors"
          >
            <p className="text-[11px] text-slate-500">Em Tramitação</p>
            <p className="text-xl font-semibold text-slate-900 tabular mt-0.5">
              {senadoCounts.em_tramitacao}
            </p>
          </Link>
          <Link
            href="/legislativo?casa=senado&view=votacoes"
            className="p-3 rounded-lg bg-[#FAFAFA] hover:bg-slate-100/80 border border-slate-200/70 transition-colors"
          >
            <p className="text-[11px] text-slate-500">Votações Nominais</p>
            <p className="text-xl font-semibold text-slate-900 tabular mt-0.5">
              {senadoCounts.votacoes}
            </p>
          </Link>
          <Link
            href="/territorio"
            className="p-3 rounded-lg bg-[#FAFAFA] hover:bg-slate-100/80 border border-slate-200/70 transition-colors"
          >
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <MapPin className="w-3 h-3 text-brand-600" /> Votação TSE 2026
            </p>
            <p className="text-xl font-semibold text-slate-900 tabular mt-0.5">
              {Number(kpis.votos_senado_2026_total).toLocaleString('pt-BR')}
            </p>
          </Link>
          <Link
            href="/emendas"
            className="p-3 rounded-lg bg-[#FAFAFA] hover:bg-slate-100/80 border border-slate-200/70 transition-colors"
          >
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <DollarSign className="w-3 h-3 text-emerald-600" /> Emendas Pagas
            </p>
            <p className="text-xl font-semibold text-slate-900 tabular mt-0.5">
              {formatCompactBRL(kpis.emendas_pagas_historico)}
            </p>
          </Link>
        </div>
      </section>

      {/* Bloco 3: Visão Setorial Clicável (Regra de Ouro por Setor) */}
      <section aria-labelledby="heading-setores">
        <div className="flex items-center justify-between mb-3">
          <h2 id="heading-setores" className="section-label">
            Visão Setorial Clicável · Pedidos × Emendas Pagas × Entregas na Ponta
          </h2>
        </div>

        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense">
              <thead>
                <tr>
                  <th>Setor Estratégico</th>
                  <th className="text-right">Pedidos Mapeados</th>
                  <th className="text-right">Urgentes</th>
                  <th className="text-right">Demanda Estimada</th>
                  <th className="text-right">Emendas Pagas</th>
                  <th className="text-right">Entregas Concluídas</th>
                  <th className="text-right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {sectors.map((sec) => (
                  <tr key={sec.slug}>
                    <td className="font-medium text-slate-900">{sec.label}</td>
                    <td className="text-right tabular font-medium text-slate-900">
                      {sec.total_demands.toLocaleString('pt-BR')}
                    </td>
                    <td className="text-right tabular">
                      {sec.urgent_demands > 0 ? (
                        <span className="px-1.5 py-0.5 rounded bg-brand-50 text-brand-700 text-xs font-medium">
                          {sec.urgent_demands}
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="text-right tabular text-slate-600">
                      {formatCompactBRL(sec.requested_value)}
                    </td>
                    <td className="text-right tabular font-medium text-emerald-700">
                      {formatCompactBRL(sec.pago_total)}
                    </td>
                    <td className="text-right tabular text-slate-700">
                      {sec.entregas_concluidas}
                    </td>
                    <td className="text-right">
                      <Link
                        href={`/demandas?setor=${sec.slug}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-brand-600"
                      >
                        Ver carteira <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
