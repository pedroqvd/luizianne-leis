'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { clientApi } from '@/lib/client-api';
import { formatCompactBRL, formatDateBR } from '@/lib/utils';
import {
  Search,
  Upload,
  Building2,
  Landmark,
  CheckCircle2,
  X,
  Loader2,
  ArrowUpRight,
} from 'lucide-react';

interface Props {
  data: {
    totals: {
      votes2026: number;
      votes2022: number;
      firstPlaceCities: number;
      alliedMayors: number;
      municipalitiesCount: number;
      institutionsCount: number;
    };
    municipalities: any[];
    institutions: any[];
  };
  isAdmin: boolean;
  initialMunicipioIbge?: string;
}

const RELATIONSHIP_LABELS: Record<string, { label: string; style: string }> = {
  aliado_prioritario:     { label: 'Aliado Prioritário',     style: 'bg-brand-50 text-brand-700 border-brand-200' },
  base_elmano_luizianne:  { label: 'Base Aliada',            style: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  parceiro_estrategico:   { label: 'Parceiro Estratégico',   style: 'bg-blue-50 text-blue-700 border-blue-200' },
  parceiro_institucional: { label: 'Parceiro Institucional', style: 'bg-slate-100 text-slate-700 border-slate-200' },
  em_articulacao:         { label: 'Em Articulação',         style: 'bg-amber-50 text-amber-700 border-amber-200' },
  institucional:          { label: 'Institucional',          style: 'bg-slate-100 text-slate-600 border-slate-200' },
  oposicao:               { label: 'Oposição',               style: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export function TerritorioOverviewClient({ data, isAdmin, initialMunicipioIbge }: Props) {
  const [tab, setTab] = useState<'municipios' | 'instituicoes'>('municipios');
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedMunIbge, setSelectedMunIbge] = useState<string | null>(initialMunicipioIbge ?? null);

  // Importador CSV/JSON TSE 2026
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importYear, setImportYear] = useState<'2026' | '2022'>('2026');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);

  const regions = useMemo(() => {
    const set = new Set<string>();
    for (const m of data.municipalities) {
      if (m.macro_region) set.add(m.macro_region);
    }
    return Array.from(set).sort();
  }, [data.municipalities]);

  const filteredMunicipalities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.municipalities.filter((m) => {
      if (regionFilter && m.macro_region !== regionFilter) return false;
      if (statusFilter && m.relationship_status !== statusFilter) return false;
      if (q) {
        const hay = `${m.name} ${m.mayor_name ?? ''} ${m.mayor_party ?? ''} ${m.ibge_code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.municipalities, search, regionFilter, statusFilter]);

  const filteredInstitutions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.institutions.filter((inst) => {
      if (regionFilter && inst.macro_region !== regionFilter) return false;
      if (q) {
        const hay = `${inst.name} ${inst.short_name ?? ''} ${inst.municipality_name ?? ''} ${inst.leader_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.institutions, search, regionFilter]);

  const selectedMun = useMemo(
    () => data.municipalities.find((m) => m.ibge_code === selectedMunIbge) ?? null,
    [data.municipalities, selectedMunIbge],
  );

  const selectedCityInstitutions = useMemo(
    () =>
      selectedMun
        ? data.institutions.filter((i) => i.municipality_ibge === selectedMun.ibge_code)
        : [],
    [data.institutions, selectedMun],
  );

  async function handleTseImport(e: React.FormEvent) {
    e.preventDefault();
    if (!csvText.trim()) return;
    setImporting(true);
    setImportResult(null);
    try {
      const trimmed = csvText.trim();
      const payload = trimmed.startsWith('[')
        ? {
            rows: JSON.parse(trimmed),
            defaultYear: Number(importYear),
            defaultOffice: importYear === '2026' ? ('senador' as const) : ('deputado_federal' as const),
          }
        : {
            csv: trimmed,
            defaultYear: Number(importYear),
            defaultOffice: importYear === '2026' ? ('senador' as const) : ('deputado_federal' as const),
          };

      const res = await clientApi<{ upserted: number }>('/territorio/tse/import', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setImportResult(`Importação concluída: ${res.upserted} municípios atualizados.`);
      setTimeout(() => window.location.reload(), 900);
    } catch (err: any) {
      setImportResult(`Erro na importação: ${err.message ?? 'verifique o formato CSV/JSON'}`);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Cabeçalho + KPIs de Território & TSE 2026 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Território &amp; Instituições</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            184 Municípios do Ceará · Separação Fiel Prefeitura (Bloco A) vs. Instituições &amp; Movimentos (Bloco B) · Votação TSE Senado 2026
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            id="btn-open-tse-import"
            onClick={() => setImportOpen(true)}
            className="btn-secondary text-xs shrink-0"
          >
            <Upload className="w-3.5 h-3.5" /> Reimportar TSE (CSV/JSON)
          </button>
        )}
      </div>

      {/* Faixa de indicadores enxutos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="stat-card">
          <p className="section-label">Votos Senado 2026 (CE)</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {data.totals.votes2026.toLocaleString('pt-BR')}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular">
            Eleita · 2ª mais votada do CE · 29,06% (TSE)
          </p>
          <p className="text-xs text-slate-400 tabular">
            Dep. Federal 2022: {data.totals.votes2022.toLocaleString('pt-BR')} votos
          </p>
        </div>
        <div className="stat-card">
          <p className="section-label">1º Lugar na Cidade (2026)</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {data.totals.firstPlaceCities}{' '}
            <span className="text-sm font-normal text-slate-400">/ {data.totals.municipalitiesCount}</span>
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Municípios liderados</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Prefeituras Aliadas (Bloco A)</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {data.totals.alliedMayors}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Gestões 2025–2028 na base</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Instituições &amp; OSCs (Bloco B)</p>
          <p className="text-2xl font-semibold text-slate-900 tabular mt-1">
            {data.totals.institutionsCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Universidades, Hospitais, IFCE &amp; Movimentos</p>
        </div>
      </div>

      {/* Barra de alternância e filtros */}
      <div className="card-surface p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0] self-start">
          <button
            type="button"
            onClick={() => setTab('municipios')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'municipios'
                ? 'bg-white text-slate-950 shadow-sm font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            184 Municípios &amp; Prefeituras ({filteredMunicipalities.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('instituicoes')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'instituicoes'
                ? 'bg-white text-slate-950 shadow-sm font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Instituições, Universidades &amp; Movimentos ({filteredInstitutions.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar cidade, prefeito ou instituição…"
              className="input pl-8 py-1.5 text-xs"
            />
          </div>
          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="input w-auto py-1.5 text-xs"
          >
            <option value="">Todas as Macrorregiões</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          {tab === 'municipios' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input w-auto py-1.5 text-xs"
            >
              <option value="">Todos os Alinhamentos</option>
              <option value="aliado_prioritario">Aliado Prioritário</option>
              <option value="base_elmano_luizianne">Base Aliada</option>
              <option value="parceiro_institucional">Parceiro Institucional</option>
              <option value="em_articulacao">Em Articulação</option>
            </select>
          )}
        </div>
      </div>

      {/* Tabela Executiva Densa */}
      {tab === 'municipios' ? (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense">
              <thead>
                <tr>
                  <th>Município</th>
                  <th>Prefeito(a) 2025–2028</th>
                  <th>Alinhamento</th>
                  <th className="text-right">Senado 2026</th>
                  <th className="text-right">% · Pos.</th>
                  <th className="text-right">Dep. 2022</th>
                  <th className="text-right">Via Prefeitura (A)</th>
                  <th className="text-right">Via Instituições (B)</th>
                </tr>
              </thead>
              <tbody>
                {filteredMunicipalities.map((m) => {
                  const rel =
                    RELATIONSHIP_LABELS[m.relationship_status] ?? RELATIONSHIP_LABELS.institucional;
                  return (
                    <tr
                      key={m.ibge_code}
                      onClick={() => setSelectedMunIbge(m.ibge_code)}
                      className="cursor-pointer"
                    >
                      <td>
                        <p className="font-medium text-slate-900">{m.name}</p>
                        <p className="text-[11px] text-slate-400">{m.macro_region}</p>
                      </td>
                      <td>
                        <p className="text-xs font-medium text-slate-800">{m.mayor_name ?? '—'}</p>
                        <p className="text-[11px] text-slate-400">{m.mayor_party ?? ''}</p>
                      </td>
                      <td>
                        <span className={`badge text-[11px] ${rel.style}`}>{rel.label}</span>
                      </td>
                      <td className="text-right tabular font-semibold text-slate-900">
                        {Number(m.votes_senado_2026 ?? 0).toLocaleString('pt-BR')}
                      </td>
                      <td className="text-right tabular text-xs text-slate-600">
                        {m.pct_senado_2026 ? `${m.pct_senado_2026}%` : '—'}
                        {m.rank_senado_2026 ? ` · ${m.rank_senado_2026}º` : ''}
                      </td>
                      <td className="text-right tabular text-xs text-slate-500">
                        {Number(m.votes_deputada_2022 ?? 0).toLocaleString('pt-BR')}
                      </td>
                      <td className="text-right tabular text-xs">
                        <span className="text-slate-700 font-medium">
                          {m.prefeitura_demands_count} ped.
                        </span>{' '}
                        ·{' '}
                        <span className="text-emerald-700">
                          {formatCompactBRL(m.prefeitura_emendas_pago)}
                        </span>
                      </td>
                      <td className="text-right tabular text-xs">
                        {m.institutions_count > 0 ? (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                            {m.institutions_count} inst.
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense">
              <thead>
                <tr>
                  <th>Instituição / Movimento</th>
                  <th>Tipo</th>
                  <th>Município</th>
                  <th>Direção / Liderança</th>
                  <th className="text-right">Encontros</th>
                  <th className="text-right">Pedidos</th>
                  <th className="text-right">Recursos Pagos</th>
                </tr>
              </thead>
              <tbody>
                {filteredInstitutions.map((inst) => (
                  <tr key={inst.id}>
                    <td className="font-medium text-slate-900">{inst.name}</td>
                    <td className="text-xs text-slate-500">{inst.sub_type ?? inst.type}</td>
                    <td className="text-xs text-slate-700">{inst.municipality_name ?? 'Ceará'}</td>
                    <td className="text-xs text-slate-600">{inst.leader_name ?? '—'}</td>
                    <td className="text-right tabular text-xs">{inst.meetings_count ?? 0}</td>
                    <td className="text-right tabular text-xs font-medium">
                      {inst.demands_count ?? 0}
                    </td>
                    <td className="text-right tabular text-xs font-medium text-emerald-700">
                      {formatCompactBRL(inst.emendas_pago_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Slide-over Ficha do Município (Separação Obrigatória Bloco A Prefeitura vs Bloco B Instituições) */}
      {selectedMun && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/20 backdrop-blur-[1px]"
          onClick={() => setSelectedMunIbge(null)}
        >
          <div
            className="w-full max-w-xl bg-white h-full border-l border-[#E2E8F0] shadow-popover overflow-y-auto p-6 space-y-6 animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {selectedMun.macro_region} · IBGE {selectedMun.ibge_code}
                </span>
                <h2 className="text-xl font-semibold text-slate-900 mt-0.5">{selectedMun.name}</h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular">
                  População: {Number(selectedMun.population ?? 0).toLocaleString('pt-BR')} hab. · Senado 2026:{' '}
                  <strong className="text-slate-900">
                    {Number(selectedMun.votes_senado_2026 ?? 0).toLocaleString('pt-BR')} votos
                  </strong>{' '}
                  ({selectedMun.pct_senado_2026}% · {selectedMun.rank_senado_2026}º lugar)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMunIbge(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Bloco A — Via Prefeitura / Gestão Municipal */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFAFA] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-brand-600" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
                    Bloco A — Via Prefeitura / Gestão Municipal
                  </h3>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  Último encontro: {formatDateBR(selectedMun.last_meeting_at)}
                </span>
              </div>

              <div className="bg-white rounded-lg border border-slate-200/80 p-3.5">
                <p className="text-sm font-semibold text-slate-900">
                  Prefeito(a): {selectedMun.mayor_name ?? '—'}{' '}
                  {selectedMun.mayor_party ? `(${selectedMun.mayor_party})` : ''}
                </p>
                {selectedMun.vice_mayor_name && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    Vice-Prefeito(a): {selectedMun.vice_mayor_name}
                  </p>
                )}

                <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 text-center">
                  <div>
                    <p className="text-[11px] text-slate-400">Encontros</p>
                    <p className="text-sm font-semibold text-slate-900 tabular">
                      {selectedMun.prefeitura_meetings_count}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Pedidos da Prefeitura</p>
                    <p className="text-sm font-semibold text-slate-900 tabular">
                      {selectedMun.prefeitura_demands_count}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Pago à Prefeitura</p>
                    <p className="text-sm font-semibold text-emerald-700 tabular">
                      {formatCompactBRL(selectedMun.prefeitura_emendas_pago)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Bloco B — Via Instituições, Universidades, Hospitais & Movimentos */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-slate-700" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
                    Bloco B — Via Instituições, Universidades, Hospitais &amp; Movimentos
                  </h3>
                </div>
                <span className="text-[11px] font-semibold tabular px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  {selectedCityInstitutions.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Recursos e apoios destinados diretamente a universidades, campi IFCE, hospitais e movimentos sociais, contabilizados separadamente da gestão municipal.
              </p>

              {selectedCityInstitutions.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center border border-dashed border-slate-200 rounded-lg">
                  Nenhuma instituição/OSC cadastrada separadamente neste município ainda.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg">
                  {selectedCityInstitutions.map((inst) => (
                    <div key={inst.id} className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 truncate">{inst.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {inst.leader_name ?? inst.sub_type}
                        </p>
                      </div>
                      <div className="text-right shrink-0 text-[11px] tabular">
                        <span className="text-slate-700 font-medium">
                          Pediu {inst.demands_count}×
                        </span>
                        <span className="block text-emerald-700 font-medium">
                          {formatCompactBRL(inst.emendas_pago_total)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <Link
                href={`/demandas?municipio=${selectedMun.ibge_code}`}
                className="btn-secondary text-xs"
              >
                Ver Demandas de {selectedMun.name} <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href={`/presenca?municipio=${selectedMun.ibge_code}`}
                className="btn-primary text-xs"
              >
                Registrar Presença
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Importação Oficial TSE 2026 / 2022 */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/25 backdrop-blur-[1px]"
          onClick={() => setImportOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-xl border border-[#E2E8F0] shadow-popover p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Importar Votação Oficial TSE (CSV ou JSON)
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleTseImport} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pleito Eleitoral
                </label>
                <select
                  value={importYear}
                  onChange={(e) => setImportYear(e.target.value as '2026' | '2022')}
                  className="input text-xs"
                >
                  <option value="2026">Senado Federal 2026 (Ceará — 184 municípios)</option>
                  <option value="2022">Deputada Federal 2022 (Comparativo Histórico)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Cole o CSV oficial do TSE (`;` ou `,`) ou array JSON
                </label>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={'CD_MUNICIPIO_IBGE;NM_MUNICIPIO;NM_VOTAVEL;QT_VOTOS_NOMINAIS;PC_VOTOS;NR_COLOCACAO\n2304400;FORTALEZA;LUIZIANNE LINS;515500;34,80;1'}
                  className="input font-mono text-xs"
                  required
                />
              </div>
              {importResult && (
                <p className="text-xs px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  {importResult}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="btn-secondary text-xs"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={importing} className="btn-primary text-xs">
                  {importing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Processando…
                    </>
                  ) : (
                    'Importar Dados TSE'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
