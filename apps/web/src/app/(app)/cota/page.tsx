import Link from 'next/link';
import { api } from '@/lib/api';
import { requireTabAccess } from '@/lib/auth-guard';
import { formatBRL, formatCompactBRL, formatDateBR } from '@/lib/utils';
import { ExternalLink, Receipt } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function CotaPage({
  searchParams,
}: {
  searchParams?: { casa?: string; ano?: string; search?: string };
}) {
  await requireTabAccess('cota');

  const casa = searchParams?.casa === 'SF' || searchParams?.casa === 'CD' ? searchParams.casa : '';
  const ano = searchParams?.ano ?? '';
  const search = searchParams?.search ?? '';

  const qs = new URLSearchParams();
  if (casa) qs.set('casa', casa);
  if (ano) qs.set('ano', ano);
  if (search) qs.set('search', search);
  qs.set('limit', '80');

  let listData: { rows: any[]; total: number } = { rows: [], total: 0 };
  let stats: any = null;
  let byYear: any[] = [];

  try {
    [listData, stats, byYear] = await Promise.all([
      api<{ rows: any[]; total: number }>(`/ceap?${qs.toString()}`),
      api<any>('/ceap/stats'),
      api<any[]>('/ceap/by-year'),
    ]);
  } catch {
    // fallback silencioso
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Cota Parlamentar (CEAPS &amp; CEAP)</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Controle interno de despesas parlamentares — Senado Federal (CEAPS) e histórico Câmara dos Deputados (CEAP)
          </p>
        </div>
        <div className="inline-flex items-center p-0.5 rounded-lg bg-white border border-[#E2E8F0] self-start">
          {[
            { key: '', label: 'Consolidado' },
            { key: 'SF', label: 'Senado (CEAPS)' },
            { key: 'CD', label: 'Acervo Câmara (CEAP)' },
          ].map((opt) => (
            <Link
              key={opt.key}
              href={`/cota${opt.key ? `?casa=${opt.key}` : ''}`}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                casa === opt.key
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="stat-card">
          <p className="section-label">Total Líquido Registrado</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {formatCompactBRL(stats?.total_liquido ?? 0)}
          </p>
        </div>
        <div className="stat-card">
          <p className="section-label">Documentos Auditados</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {Number(stats?.total ?? 0).toLocaleString('pt-BR')}
          </p>
        </div>
        <div className="stat-card">
          <p className="section-label">Fornecedores Distintos</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {Number(stats?.fornecedores ?? 0).toLocaleString('pt-BR')}
          </p>
        </div>
        <div className="stat-card">
          <p className="section-label">Série Histórica</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {stats?.ano_inicio ? `${stats.ano_inicio}–${stats.ano_fim}` : '2015–2027+'}
          </p>
        </div>
      </div>

      <form method="GET" action="/cota" className="card-surface p-3 flex flex-wrap items-center gap-2">
        {casa && <input type="hidden" name="casa" value={casa} />}
        <input
          name="search"
          defaultValue={search}
          placeholder="Buscar fornecedor ou CNPJ/CPF…"
          className="input flex-1 min-w-[220px] py-1.5 text-xs"
        />
        <select name="ano" defaultValue={ano} className="input w-auto py-1.5 text-xs">
          <option value="">Todos os anos</option>
          {byYear.map((y: any) => (
            <option key={y.ano} value={y.ano}>
              {y.ano} ({formatCompactBRL(y.liquido)})
            </option>
          ))}
        </select>
        <button type="submit" className="btn-secondary py-1.5 text-xs">
          Filtrar
        </button>
      </form>

      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table-dense">
            <thead>
              <tr>
                <th>Casa</th>
                <th>Competência</th>
                <th>Data</th>
                <th>Tipo de Despesa</th>
                <th>Fornecedor</th>
                <th className="text-right">Valor Líquido</th>
                <th className="text-right">Comprovante</th>
              </tr>
            </thead>
            <tbody>
              {listData.rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                    <Receipt className="w-5 h-5 text-slate-300 mx-auto mb-1.5" />
                    Nenhum documento encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                listData.rows.map((r: any) => (
                  <tr key={r.id}>
                    <td>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[11px] font-semibold text-slate-700">
                        {r.casa ?? 'CD'}
                      </span>
                    </td>
                    <td className="tabular text-xs text-slate-600">
                      {String(r.mes).padStart(2, '0')}/{r.ano}
                    </td>
                    <td className="tabular text-xs text-slate-500">
                      {formatDateBR(r.data_documento)}
                    </td>
                    <td className="text-xs text-slate-800 max-w-[260px] truncate">
                      {r.tipo_despesa}
                    </td>
                    <td>
                      <p className="text-xs font-medium text-slate-900 truncate max-w-[260px]">
                        {r.nome_fornecedor ?? r.fornecedor ?? '—'}
                      </p>
                      {r.cnpj_cpf && (
                        <p className="text-[11px] text-slate-400 tabular">{r.cnpj_cpf}</p>
                      )}
                    </td>
                    <td className="text-right tabular text-xs font-semibold text-slate-900">
                      {formatBRL(r.valor_liquido)}
                    </td>
                    <td className="text-right">
                      {r.url_documento ? (
                        <a
                          href={r.url_documento}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-brand-600"
                        >
                          Nota <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
