import Link from 'next/link';
import { api } from '@/lib/api';
import { requireTabAccess } from '@/lib/auth-guard';
import { formatDateBR } from '@/lib/utils';
import { Landmark, BookOpen, ExternalLink, Download } from 'lucide-react';

export const dynamic = 'force-dynamic';

type CasaMode = 'senado' | 'camara';
type SubView = 'materias' | 'relatorias' | 'votacoes' | 'pronunciamentos' | 'comissoes';

export default async function LegislativoUnifiedPage({
  searchParams,
}: {
  searchParams?: {
    casa?: string;
    view?: string;
    papel?: string;
    search?: string;
    year?: string;
    type?: string;
  };
}) {
  await requireTabAccess('legislativo');

  // Abre por padrão em Senado Federal conforme especificação v2
  const casa: CasaMode = searchParams?.casa === 'camara' ? 'camara' : 'senado';
  const view: SubView = (
    ['materias', 'relatorias', 'votacoes', 'pronunciamentos', 'comissoes'].includes(
      searchParams?.view ?? '',
    )
      ? searchParams?.view
      : searchParams?.papel === 'relatoria'
        ? 'relatorias'
        : 'materias'
  ) as SubView;

  const search = searchParams?.search ?? '';
  const year = searchParams?.year ?? '';
  const type = searchParams?.type ?? '';

  let senadoSummary: any = null;
  let rows: any[] = [];
  let total = 0;

  if (casa === 'senado') {
    try {
      senadoSummary = await api<any>('/senado/summary');
      if (view === 'materias' || view === 'relatorias') {
        const qs = new URLSearchParams({ limit: '60' });
        if (view === 'relatorias') qs.set('papel', 'relatoria');
        if (search) qs.set('search', search);
        if (year) qs.set('ano', year);
        if (type) qs.set('sigla', type);
        const res = await api<{ rows: any[]; total: number }>(`/senado/materias?${qs}`);
        rows = res.rows;
        total = res.total;
      } else if (view === 'votacoes') {
        const qs = new URLSearchParams({ limit: '60' });
        if (search) qs.set('search', search);
        const res = await api<{ rows: any[]; total: number }>(`/senado/votacoes?${qs}`);
        rows = res.rows;
        total = res.total;
      } else if (view === 'pronunciamentos') {
        const qs = new URLSearchParams({ limit: '60' });
        if (search) qs.set('search', search);
        const res = await api<{ rows: any[]; total: number }>(`/senado/pronunciamentos?${qs}`);
        rows = res.rows;
        total = res.total;
      } else if (view === 'comissoes') {
        const res = await api<any[]>('/senado/comissoes');
        rows = res ?? [];
        total = rows.length;
      }
    } catch {
      rows = [];
    }
  } else {
    try {
      if (view === 'materias' || view === 'relatorias') {
        const qs = new URLSearchParams({ limit: '60' });
        if (view === 'relatorias') qs.set('role', 'relator');
        if (search) qs.set('search', search);
        if (year) qs.set('year', year);
        if (type) qs.set('type', type);
        const res = await api<{ rows: any[]; total: number }>(`/propositions?${qs}`);
        rows = res.rows;
        total = res.total;
      } else if (view === 'votacoes') {
        const res = await api<any>('/votes?limit=60');
        rows = Array.isArray(res) ? res : (res?.rows ?? []);
        total = res?.total ?? rows.length;
      } else if (view === 'pronunciamentos') {
        const qs = new URLSearchParams({ limit: '50' });
        if (search) qs.set('search', search);
        const res = await api<{ rows: any[]; total: number }>(`/discursos?${qs}`);
        rows = res.rows;
        total = res.total;
      } else if (view === 'comissoes') {
        const [comms, frentes] = await Promise.all([
          api<any[]>('/commissions/target').catch(() => []),
          api<any[]>('/frentes').catch(() => []),
        ]);
        rows = [
          ...(comms ?? []).map((c: any) => ({ ...c, _kind: 'Comissão Câmara' })),
          ...(frentes ?? []).map((f: any) => ({
            id: `f-${f.id}`,
            sigla: 'FRENTE',
            name: f.titulo,
            role: 'Integrante',
            _kind: 'Frente Parlamentar',
          })),
        ];
        total = rows.length;
      }
    } catch {
      rows = [];
    }
  }

  function buildUrl(nextCasa: CasaMode, nextView: SubView) {
    const p = new URLSearchParams();
    p.set('casa', nextCasa);
    p.set('view', nextView);
    if (search) p.set('search', search);
    return `/legislativo?${p.toString()}`;
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Topo com Seletor de Casa: Senado Federal (padrão) <-> Acervo Câmara */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Atuação Legislativa Unificada</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Matérias, Relatorias, Votações, Pronunciamentos, Comissões e demandas de apoio legislativo vinculadas
          </p>
        </div>

        <div
          id="house-selector"
          className="inline-flex items-center p-1 rounded-xl bg-white border border-[#E2E8F0] shadow-card self-start"
        >
          <Link
            href={buildUrl('senado', view)}
            id="switch-casa-senado"
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              casa === 'senado'
                ? 'bg-brand-600 text-white font-semibold shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            Senado Federal (2027–2035)
          </Link>
          <Link
            href={buildUrl('camara', view)}
            id="switch-casa-camara"
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              casa === 'camara'
                ? 'bg-slate-900 text-white font-semibold shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            3º Mandato &amp; Acervo Câmara (2015–2027)
          </Link>
        </div>
      </div>

      {/* Sub-filtros unificados (substituindo 5 abas soltas antigas) + busca */}
      <div className="card-surface p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {(
            [
              { key: 'materias',        label: casa === 'senado' ? 'Matérias & Projetos' : 'Proposições' },
              { key: 'relatorias',      label: 'Relatorias' },
              { key: 'votacoes',        label: 'Votações' },
              { key: 'pronunciamentos', label: 'Pronunciamentos' },
              { key: 'comissoes',       label: casa === 'senado' ? 'Comissões Senado/CN' : 'Comissões & Frentes' },
            ] as Array<{ key: SubView; label: string }>
          ).map((sub) => (
            <Link
              key={sub.key}
              href={buildUrl(casa, sub.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                view === sub.key
                  ? 'bg-slate-100 text-slate-950 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {sub.label}
            </Link>
          ))}
        </div>

        <form method="GET" action="/legislativo" className="flex items-center gap-2">
          <input type="hidden" name="casa" value={casa} />
          <input type="hidden" name="view" value={view} />
          <input
            name="search"
            defaultValue={search}
            placeholder="Filtrar número, sigla ou ementa…"
            className="input py-1.5 text-xs w-56"
          />
          <button type="submit" className="btn-secondary py-1.5 text-xs">
            Buscar
          </button>
          {casa === 'camara' && view === 'materias' && (
            <a
              href={`/legislativo/export?search=${encodeURIComponent(search)}`}
              className="btn-secondary py-1.5 text-xs"
              title="Exportar CSV"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </a>
          )}
        </form>
      </div>

      {/* Status de transição limpa caso o Senado esteja aguardando início de legislatura/código */}
      {casa === 'senado' &&
        rows.length === 0 &&
        senadoSummary?.parlamentar?.status === 'awaiting_posse_2027' && (
          <div className="card-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Conector Dados Abertos do Senado Federal pronto e ativo
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Assim que o código parlamentar da Senadora Luizianne Lins estiver publicado em{' '}
                <code className="text-slate-700 bg-slate-100 px-1 py-0.5 rounded">
                  legis.senado.leg.br/dadosabertos
                </code>{' '}
                (ou configurado em <code className="text-slate-700 bg-slate-100 px-1 py-0.5 rounded">SENADO_PARLAMENTAR_CODIGO</code>), matérias, relatorias, votações, discursos e comissões passam a sincronizar automaticamente. Enquanto isso, consulte todo o acervo histórico na chave ao lado.
              </p>
            </div>
            <Link href={buildUrl('camara', view)} className="btn-secondary text-xs shrink-0">
              Consultar Acervo Câmara (2015–2027)
            </Link>
          </div>
        )}

      {/* Tabela Densa Unificada */}
      <div className="card-surface overflow-hidden">
        <div className="px-4 py-2.5 bg-[#FAFAFA] border-b border-[#E2E8F0] flex items-center justify-between text-xs text-slate-500">
          <span>
            Exibindo <strong className="text-slate-900 tabular">{rows.length}</strong> de{' '}
            <strong className="text-slate-900 tabular">{total}</strong> registros
          </span>
          <span>{casa === 'senado' ? 'Fonte: Senado Federal' : 'Fonte: Câmara dos Deputados'}</span>
        </div>

        <div className="overflow-x-auto">
          {(view === 'materias' || view === 'relatorias') && (
            <table className="table-dense">
              <thead>
                <tr>
                  <th>Identificação</th>
                  <th>Ementa / Resumo</th>
                  <th>Situação / Órgão</th>
                  <th>Apresentação</th>
                  {casa === 'senado' && <th className="text-right">Demandas Vinculadas</th>}
                  <th className="text-right">Ficha</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                      Nenhuma matéria encontrada para este recorte.
                    </td>
                  </tr>
                ) : (
                  rows.map((r: any) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap font-semibold text-slate-900 text-xs">
                        {casa === 'senado'
                          ? r.identificacao
                          : `${r.type} ${r.number}/${r.year}`}
                      </td>
                      <td className="text-xs text-slate-700 max-w-xl">
                        <p className="line-clamp-2">{r.ementa ?? r.summary ?? r.title ?? '—'}</p>
                      </td>
                      <td className="text-xs text-slate-600">
                        {r.situacao_atual ?? r.status ?? r.colegiado_sigla ?? 'Em tramitação'}
                      </td>
                      <td className="text-xs text-slate-500 tabular whitespace-nowrap">
                        {formatDateBR(r.data_apresentacao ?? r.presented_at)}
                      </td>
                      {casa === 'senado' && (
                        <td className="text-right tabular text-xs">
                          {Number(r.linked_demands_count ?? 0) > 0 ? (
                            <span className="px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-semibold">
                              {r.linked_demands_count} pedido(s)
                            </span>
                          ) : (
                            <span className="text-slate-300">0</span>
                          )}
                        </td>
                      )}
                      <td className="text-right whitespace-nowrap">
                        {casa === 'camara' ? (
                          <Link
                            href={`/legislativo/${r.id}`}
                            className="text-xs font-medium text-slate-700 hover:text-brand-600"
                          >
                            Detalhes
                          </Link>
                        ) : r.url_documento ? (
                          <a
                            href={r.url_documento}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-brand-600"
                          >
                            Senado <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {view === 'votacoes' && (
            <table className="table-dense">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Matéria / Sessão</th>
                  <th>Descrição</th>
                  <th>Voto da Parlamentar</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                      Nenhuma votação encontrada.
                    </td>
                  </tr>
                ) : (
                  rows.map((v: any) => (
                    <tr key={v.id}>
                      <td className="tabular text-xs text-slate-500 whitespace-nowrap">
                        {formatDateBR(v.data_sessao ?? v.date)}
                      </td>
                      <td className="text-xs font-medium text-slate-900 whitespace-nowrap">
                        {v.identificacao ?? v.proposition_title ?? `Sessão ${v.session_id ?? ''}`}
                      </td>
                      <td className="text-xs text-slate-600 max-w-lg">
                        <p className="line-clamp-2">
                          {v.descricao_votacao ?? v.ementa ?? v.proposition_summary ?? '—'}
                        </p>
                      </td>
                      <td>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-xs font-semibold">
                          {v.voto_senadora ?? v.vote ?? '—'}
                        </span>
                      </td>
                      <td className="text-xs text-slate-500">{v.resultado ?? 'Registrado'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {view === 'pronunciamentos' && (
            <table className="table-dense">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Fase / Uso da Palavra</th>
                  <th>Resumo / Súmula</th>
                  <th className="text-right">Texto</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-xs text-slate-400">
                      Nenhum pronunciamento encontrado.
                    </td>
                  </tr>
                ) : (
                  rows.map((d: any) => (
                    <tr key={d.id}>
                      <td className="tabular text-xs text-slate-500 whitespace-nowrap">
                        {formatDateBR(d.data_pronunciamento ?? d.data_hora_inicio)}
                      </td>
                      <td className="text-xs font-medium text-slate-800">
                        {d.tipo_uso_palavra ?? d.tipo_discurso ?? d.fase_evento ?? 'Plenário'}
                      </td>
                      <td className="text-xs text-slate-600 max-w-2xl">
                        <p className="line-clamp-2">{d.resumo ?? d.sumario ?? d.transcricao ?? '—'}</p>
                      </td>
                      <td className="text-right">
                        {d.url_texto ? (
                          <a
                            href={d.url_texto}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-slate-700 hover:text-brand-600"
                          >
                            Íntegra <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {view === 'comissoes' && (
            <table className="table-dense">
              <thead>
                <tr>
                  <th>Sigla</th>
                  <th>Colegiado / Frente</th>
                  <th>Participação / Papel</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-xs text-slate-400">
                      Nenhuma comissão encontrada.
                    </td>
                  </tr>
                ) : (
                  rows.map((c: any, idx: number) => (
                    <tr key={c.id ?? idx}>
                      <td className="text-xs font-semibold text-slate-900">
                        {c.sigla_comissao ?? c.acronym ?? c.sigla ?? 'COL'}
                      </td>
                      <td className="text-xs text-slate-800">
                        {c.nome_comissao ?? c.name ?? c.titulo}
                      </td>
                      <td className="text-xs text-slate-600">
                        {c.participacao ?? c.role ?? 'Titular'}
                      </td>
                      <td className="text-xs text-slate-500">
                        {c._kind ?? (c.ativa ? 'Ativa' : 'Histórico')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
