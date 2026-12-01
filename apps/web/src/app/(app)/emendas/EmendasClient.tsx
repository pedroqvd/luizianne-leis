'use client';

import { useMemo, useState, useTransition } from 'react';
import {
  upsertEmendaTrackingAction,
  uploadEmendaEvidenceAction,
} from '@/app/(app)/actions/emendas';
import { formatCompactBRL } from '@/lib/utils';
import {
  Search,
  X,
  Download,
  Loader2,
  Paperclip,
  ExternalLink,
  AlertCircle,
  DollarSign,
  Lock,
} from 'lucide-react';

interface Row {
  id: number;
  ano: number;
  codigo_emenda: string | null;
  numero_emenda: string | null;
  tipo_emenda: string | null;
  descricao: string | null;
  descricao_funcao: string | null;
  valor_dotacao: number | string | null;
  valor_empenhado: number | string | null;
  valor_pago: number | string | null;
  orgao_orcamentario: string | null;
  municipio: string | null;
  uf: string | null;
  situacao: string | null;
  tracking: any | null;
}

interface Props {
  rows: Row[];
  stakeholders: Array<{
    id: number;
    name: string;
    short_name: string | null;
    type: string;
    municipality_ibge: string | null;
  }>;
  municipalities: Array<{ ibge_code: string; name: string }>;
  demands: Array<{
    id: number;
    title: string;
    municipality_ibge: string | null;
    stakeholder_id: number | null;
  }>;
  initialSearch: string;
  initialMunicipioIbge: string;
  initialYear: string;
  initialStage: string;
}

const STAGES = [
  { value: 'aguardando_plano', label: 'Aguardando plano', style: 'bg-slate-100 text-slate-700 border-slate-200' },
  { value: 'em_licitacao', label: 'Em licitação', style: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'em_execucao', label: 'Em execução', style: 'bg-amber-50 text-amber-700 border-amber-200' },
  { value: 'entregue_inaugurado', label: 'Entregue', style: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 'travado_pendencia', label: 'Com entrave', style: 'bg-brand-50 text-brand-700 border-brand-200' },
];

const MODALIDADES = [
  { value: 'individual', label: 'Individual' },
  { value: 'bancada', label: 'Bancada' },
  { value: 'comissao', label: 'Comissão' },
  { value: 'pix', label: 'PIX' },
];

const SECTORS = [
  { value: 'saude', label: 'Saúde' },
  { value: 'educacao', label: 'Educação' },
  { value: 'cultura', label: 'Cultura' },
  { value: 'direitos_humanos', label: 'Direitos Humanos' },
  { value: 'mulheres_juventude', label: 'Mulheres & Juventude' },
  { value: 'agricultura_recursos_hidricos', label: 'Agricultura & Hídricos' },
  { value: 'infraestrutura', label: 'Infraestrutura' },
];

const PAGE = 60;

function num(v: unknown) {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function inferModalidade(tipo?: string | null): string {
  const t = (tipo ?? '').toLowerCase();
  if (t.includes('pix') || t.includes('transfer')) return 'pix';
  if (t.includes('bancada')) return 'bancada';
  if (t.includes('comiss')) return 'comissao';
  return 'individual';
}

function cycleOf(ano: number) {
  return ano >= 2027 ? 'senado' : 'camara';
}

export function EmendasClient({
  rows: initialRows,
  stakeholders,
  municipalities,
  demands,
  initialSearch,
  initialMunicipioIbge,
  initialYear,
  initialStage,
}: Props) {
  const [rows, setRows] = useState(initialRows);
  const [cycle, setCycle] = useState<'todos' | 'senado' | 'camara'>('todos');
  const [year, setYear] = useState(initialYear);
  const [modalidade, setModalidade] = useState('');
  const [stage, setStage] = useState(initialStage);
  const [sector, setSector] = useState('');
  const [munIbge, setMunIbge] = useState(initialMunicipioIbge);
  const [search, setSearch] = useState(initialSearch);
  const [limit, setLimit] = useState(PAGE);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const munName = (ibge: string) => municipalities.find((m) => m.ibge_code === ibge)?.name ?? '';
  const stageOf = (r: Row) => r.tracking?.execution_stage ?? null;
  const modOf = (r: Row) => r.tracking?.modalidade ?? inferModalidade(r.tipo_emenda);

  const years = useMemo(
    () => Array.from(new Set(rows.map((r) => r.ano))).sort((a, b) => b - a),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const mName = munIbge ? munName(munIbge).toLowerCase() : '';
    return rows.filter((r) => {
      if (cycle !== 'todos' && cycleOf(r.ano) !== cycle) return false;
      if (year && String(r.ano) !== year) return false;
      if (modalidade && modOf(r) !== modalidade) return false;
      if (stage === 'sem_acompanhamento' ? r.tracking : stage && stageOf(r) !== stage) return false;
      if (sector && r.tracking?.sector !== sector) return false;
      if (munIbge) {
        const byTrack = r.tracking?.real_municipality_ibge === munIbge;
        const byName = (r.municipio ?? '').toLowerCase() === mName;
        if (!byTrack && !byName) return false;
      }
      if (q) {
        const hay = [
          r.codigo_emenda,
          r.numero_emenda,
          r.descricao,
          r.municipio,
          r.orgao_orcamentario,
          r.tracking?.real_municipality_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cycle, year, modalidade, stage, sector, munIbge, search]);

  const kpi = useMemo(() => {
    let dot = 0,
      emp = 0,
      pago = 0,
      entregues = 0,
      entrave = 0;
    for (const r of filtered) {
      dot += num(r.valor_dotacao);
      emp += num(r.valor_empenhado);
      pago += num(r.valor_pago);
      if (stageOf(r) === 'entregue_inaugurado') entregues++;
      if (stageOf(r) === 'travado_pendencia') entrave++;
    }
    return { dot, emp, pago, entregues, entrave };
  }, [filtered]);

  const selected = selectedId != null ? (rows.find((r) => r.id === selectedId) ?? null) : null;

  function exportCsv() {
    const header = [
      'Ano', 'Código', 'Modalidade', 'Município', 'Beneficiário', 'Objeto',
      'Dotação', 'Empenhado', 'Pago', 'Etapa física', 'Entrave',
    ];
    const lines = filtered.map((r) => {
      const st = STAGES.find((s) => s.value === stageOf(r));
      const stk = stakeholders.find((s) => s.id === r.tracking?.stakeholder_id);
      return [
        r.ano,
        r.codigo_emenda ?? r.numero_emenda ?? '',
        modOf(r),
        r.tracking?.real_municipality_name ?? r.municipio ?? '',
        stk?.short_name || stk?.name || r.orgao_orcamentario || '',
        r.descricao ?? '',
        num(r.valor_dotacao),
        num(r.valor_empenhado),
        num(r.valor_pago),
        st?.label ?? 'Sem acompanhamento',
        r.tracking?.bottleneck_reason ?? '',
      ];
    });
    const csv =
      '\uFEFF' +
      [header, ...lines]
        .map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
        .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `emendas-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const hasFilter = !!(cycle !== 'todos' || year || modalidade || stage || sector || munIbge || search);

  return (
    <div className="space-y-4 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <h1 className="page-title">Emendas</h1>
        <button type="button" onClick={exportCsv} className="btn-secondary text-xs py-2 px-3 self-start">
          <Download className="w-3.5 h-3.5" /> .CSV
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="stat-card py-3.5">
          <p className="section-label">Dotação</p>
          <p className="text-xl font-bold text-slate-900 tabular mt-1">{formatCompactBRL(kpi.dot)}</p>
        </div>
        <div className="stat-card py-3.5">
          <p className="section-label">Empenhado</p>
          <p className="text-xl font-bold text-amber-600 tabular mt-1">{formatCompactBRL(kpi.emp)}</p>
        </div>
        <div className="stat-card py-3.5">
          <p className="section-label">Pago</p>
          <p className="text-xl font-bold text-emerald-700 tabular mt-1">{formatCompactBRL(kpi.pago)}</p>
        </div>
        <button
          type="button"
          onClick={() => setStage(stage === 'entregue_inaugurado' ? '' : 'entregue_inaugurado')}
          className={`stat-card py-3.5 text-left ${stage === 'entregue_inaugurado' ? 'ring-2 ring-emerald-500' : ''}`}
        >
          <p className="section-label">Entregues na ponta</p>
          <p className="text-xl font-bold text-slate-900 tabular mt-1">{kpi.entregues}</p>
        </button>
        <button
          type="button"
          onClick={() => setStage(stage === 'travado_pendencia' ? '' : 'travado_pendencia')}
          className={`stat-card py-3.5 text-left ${stage === 'travado_pendencia' ? 'ring-2 ring-brand-500' : ''}`}
        >
          <p className="section-label">Com entrave</p>
          <p className="text-xl font-bold text-brand-600 tabular mt-1">{kpi.entrave}</p>
        </button>
      </div>

      <div className="card-surface p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {([
            ['todos', 'Todos'],
            ['senado', 'Senado 2027+'],
            ['camara', 'Câmara 2015–2027'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setCycle(k)}
              className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                cycle === k
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-white text-slate-600 border-[#E2E8F0] hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
          <select value={year} onChange={(e) => setYear(e.target.value)} className="input text-xs py-1 px-2.5 w-auto">
            <option value="">Ano</option>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <select value={modalidade} onChange={(e) => setModalidade(e.target.value)} className="input text-xs py-1 px-2.5 w-auto">
            <option value="">Modalidade</option>
            {MODALIDADES.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
          <select value={stage} onChange={(e) => setStage(e.target.value)} className="input text-xs py-1 px-2.5 w-auto">
            <option value="">Etapa</option>
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
            <option value="sem_acompanhamento">Sem acompanhamento</option>
          </select>
          <select value={sector} onChange={(e) => setSector(e.target.value)} className="input text-xs py-1 px-2.5 w-auto">
            <option value="">Setor</option>
            {SECTORS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <select value={munIbge} onChange={(e) => setMunIbge(e.target.value)} className="input text-xs py-1 px-2.5 w-auto max-w-[160px]">
            <option value="">Município</option>
            {municipalities.map((m) => (
              <option key={m.ibge_code} value={m.ibge_code}>{m.name}</option>
            ))}
          </select>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setCycle('todos'); setYear(''); setModalidade(''); setStage('');
                setSector(''); setMunIbge(''); setSearch('');
              }}
              className="text-slate-500 hover:text-brand-700 underline"
            >
              Limpar
            </button>
          )}
        </div>
        <div className="relative min-w-[230px] sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar..."
            className="input text-xs pl-8 py-1.5"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card-surface py-14 text-center text-slate-400 text-xs">
          <DollarSign className="w-7 h-7 mx-auto mb-2 opacity-30" />
          Nenhuma emenda encontrada.
        </div>
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense text-xs">
              <thead>
                <tr>
                  <th>Emenda</th>
                  <th>Município · Beneficiário</th>
                  <th>Modalidade</th>
                  <th className="text-right">Dotação</th>
                  <th className="text-right">Pago</th>
                  <th>Etapa na ponta</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, limit).map((r) => {
                  const st = STAGES.find((s) => s.value === stageOf(r));
                  const stk = stakeholders.find((s) => s.id === r.tracking?.stakeholder_id);
                  return (
                    <tr key={r.id} onClick={() => setSelectedId(r.id)} className="cursor-pointer">
                      <td className="max-w-[300px]">
                        <p className="font-semibold text-slate-900 line-clamp-1">
                          {r.ano} · {r.codigo_emenda ?? r.numero_emenda ?? `#${r.id}`}
                        </p>
                        <p className="text-[11px] text-slate-500 line-clamp-1">
                          {r.descricao ?? r.descricao_funcao ?? '—'}
                        </p>
                      </td>
                      <td className="max-w-[220px]">
                        <p className="font-medium text-slate-800 truncate">
                          {r.tracking?.real_municipality_name ?? r.municipio ?? '—'}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {stk ? `${stk.type === 'prefeitura' ? 'A' : 'B'} · ${stk.short_name || stk.name}` : r.orgao_orcamentario ?? ''}
                        </p>
                      </td>
                      <td className="text-slate-600 capitalize">{modOf(r)}</td>
                      <td className="text-right tabular font-medium">{formatCompactBRL(num(r.valor_dotacao))}</td>
                      <td className="text-right tabular font-medium text-emerald-700">{formatCompactBRL(num(r.valor_pago))}</td>
                      <td>
                        {st ? (
                          <span className={`badge border text-[10px] ${st.style}`}>{st.label}</span>
                        ) : (
                          <span className="text-slate-300 text-[11px]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtered.length > limit && (
            <div className="p-3 text-center border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="btn-secondary text-xs py-1.5 px-4">
                Mostrar mais ({filtered.length - limit})
              </button>
            </div>
          )}
        </div>
      )}

      {selected && (
        <TrackingDrawer
          key={selected.id}
          row={selected}
          stakeholders={stakeholders}
          municipalities={municipalities}
          demands={demands}
          onClose={() => setSelectedId(null)}
          onSaved={(tracking) =>
            setRows((rs) => rs.map((r) => (r.id === selected.id ? { ...r, tracking } : r)))
          }
        />
      )}
    </div>
  );
}

function TrackingDrawer({
  row,
  stakeholders,
  municipalities,
  demands,
  onClose,
  onSaved,
}: {
  row: Row;
  stakeholders: Props['stakeholders'];
  municipalities: Props['municipalities'];
  demands: Props['demands'];
  onClose: () => void;
  onSaved: (t: any) => void;
}) {
  const t = row.tracking ?? {};
  const [stage, setStage] = useState<string>(t.execution_stage ?? 'aguardando_plano');
  const [modalidade, setModalidade] = useState<string>(t.modalidade ?? inferModalidade(row.tipo_emenda));
  const [sector, setSector] = useState<string>(t.sector ?? '');
  const [stakeholderId, setStakeholderId] = useState<string>(t.stakeholder_id ? String(t.stakeholder_id) : '');
  const [munIbge, setMunIbge] = useState<string>(t.real_municipality_ibge ?? '');
  const [originDemand, setOriginDemand] = useState<string>(t.origin_demand_id ? String(t.origin_demand_id) : '');
  const [bottleneck, setBottleneck] = useState<string>(t.bottleneck_reason ?? '');
  const [delivery, setDelivery] = useState<string>(t.delivery_description ?? '');
  const [deliveredAt, setDeliveredAt] = useState<string>(t.delivered_at ? String(t.delivered_at).slice(0, 10) : '');
  const [evidence, setEvidence] = useState<string[]>(t.evidence_urls ?? []);
  const [notes, setNotes] = useState<string>(t.tracking_notes ?? '');
  const [confNotes, setConfNotes] = useState<string>(t.confidential_notes ?? '');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();

  function handleStakeholder(v: string) {
    setStakeholderId(v);
    const s = stakeholders.find((x) => String(x.id) === v);
    if (s?.municipality_ibge && !munIbge) setMunIbge(s.municipality_ibge);
  }

  async function handleUpload(file: File) {
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const url = await uploadEmendaEvidenceAction(fd);
      setEvidence((e) => [...e, url]);
    } catch (e: any) {
      setError(e?.message ?? 'Falha no envio.');
    } finally {
      setUploading(false);
    }
  }

  function save() {
    setError('');
    startTransition(async () => {
      try {
        const saved = await upsertEmendaTrackingAction({
          emenda_id: row.id,
          codigo_emenda: row.codigo_emenda,
          stakeholder_id: stakeholderId ? Number(stakeholderId) : null,
          real_municipality_ibge: munIbge || null,
          sector: sector || null,
          modalidade: modalidade || null,
          origin_demand_id: originDemand ? Number(originDemand) : null,
          execution_stage: stage,
          bottleneck_reason: stage === 'travado_pendencia' ? bottleneck : null,
          delivery_description: delivery || null,
          delivered_at: deliveredAt || null,
          evidence_urls: evidence,
          tracking_notes: notes || null,
          confidential_notes: confNotes || null,
        });
        onSaved(saved);
        onClose();
      } catch (e: any) {
        setError(e?.message ?? 'Erro ao salvar.');
      }
    });
  }

  const pageDemands = munIbge ? demands.filter((d) => d.municipality_ibge === munIbge) : demands;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]" onClick={onClose}>
      <div
        className="w-full max-w-xl bg-white h-full border-l border-[#E2E8F0] shadow-popover overflow-y-auto p-5 sm:p-6 space-y-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
          <div>
            <span className="section-label">
              {row.ano} · {row.codigo_emenda ?? row.numero_emenda ?? `#${row.id}`}
            </span>
            <h2 className="text-base font-bold text-slate-900 mt-1 leading-snug">
              {row.descricao ?? row.descricao_funcao ?? 'Emenda'}
            </h2>
            <p className="text-slate-500 mt-1 tabular">
              Dotação {formatCompactBRL(num(row.valor_dotacao))} · Empenhado{' '}
              {formatCompactBRL(num(row.valor_empenhado))} · Pago {formatCompactBRL(num(row.valor_pago))}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {row.codigo_emenda && (
          <a
            href={`https://portaldatransparencia.gov.br/emendas/${encodeURIComponent(row.codigo_emenda)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-brand-700 hover:underline"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Portal da Transparência
          </a>
        )}

        <div>
          <label className="block font-medium text-slate-700 mb-1.5">Etapa física na ponta</label>
          <div className="flex flex-wrap gap-1.5">
            {STAGES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => setStage(s.value)}
                className={`px-2.5 py-1 rounded-full border font-medium ${
                  stage === s.value ? s.style + ' ring-2 ring-offset-1 ring-slate-300' : 'bg-white text-slate-500 border-[#E2E8F0]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {stage === 'travado_pendencia' && (
          <div>
            <label className="block font-medium text-slate-700 mb-1">Motivo do entrave</label>
            <textarea value={bottleneck} onChange={(e) => setBottleneck(e.target.value)} rows={2} className="input w-full text-xs resize-none" placeholder="Ex: pendência de plano de trabalho" />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Prefeitura (A) / Instituição (B)</label>
            <select value={stakeholderId} onChange={(e) => handleStakeholder(e.target.value)} className="input w-full text-xs">
              <option value="">Sem beneficiário vinculado</option>
              {stakeholders.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.type === 'prefeitura' ? '[A] ' : '[B] '}
                  {s.short_name || s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Município real</label>
            <select value={munIbge} onChange={(e) => setMunIbge(e.target.value)} className="input w-full text-xs">
              <option value="">—</option>
              {municipalities.map((m) => (
                <option key={m.ibge_code} value={m.ibge_code}>{m.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Modalidade</label>
            <select value={modalidade} onChange={(e) => setModalidade(e.target.value)} className="input w-full text-xs">
              {MODALIDADES.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Setor</label>
            <select value={sector} onChange={(e) => setSector(e.target.value)} className="input w-full text-xs">
              <option value="">—</option>
              {SECTORS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block font-medium text-slate-700 mb-1">Demanda de origem</label>
          <select value={originDemand} onChange={(e) => setOriginDemand(e.target.value)} className="input w-full text-xs">
            <option value="">Sem demanda de origem</option>
            {pageDemands.slice(0, 200).map((d) => (
              <option key={d.id} value={d.id}>#{d.id} · {d.title.slice(0, 70)}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">O que foi entregue</label>
            <textarea value={delivery} onChange={(e) => setDelivery(e.target.value)} rows={2} className="input w-full text-xs resize-none" placeholder="Ex: Ambulância entregue ao Hospital..." />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Data entrega</label>
            <input type="date" value={deliveredAt} onChange={(e) => setDeliveredAt(e.target.value)} className="input w-full text-xs" />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-700">Evidências (foto / PDF)</span>
            <label className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline cursor-pointer">
              <Paperclip className="w-3.5 h-3.5" />
              {uploading ? 'Enviando…' : 'Anexar'}
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUpload(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {evidence.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {evidence.map((u, i) => (
                <span key={u} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0]">
                  <a href={u} target="_blank" rel="noopener noreferrer" className="hover:text-brand-700">Evidência {i + 1}</a>
                  <button type="button" onClick={() => setEvidence((e) => e.filter((x) => x !== u))} className="text-slate-400 hover:text-brand-600">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Observações</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="input w-full text-xs resize-none" />
          </div>
          <div>
            <label className="font-medium text-slate-700 mb-1 flex items-center gap-1">
              <Lock className="w-3 h-3 text-amber-600" /> Nota reservada
            </label>
            <textarea value={confNotes} onChange={(e) => setConfNotes(e.target.value)} rows={2} className="input w-full text-xs resize-none" />
          </div>
        </div>

        {error && (
          <p className="flex items-center gap-1.5 text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5" /> {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
          <button type="button" onClick={onClose} className="btn-secondary text-xs py-2 px-4">Cancelar</button>
          <button type="button" onClick={save} disabled={pending} className="btn-primary text-xs py-2 px-5">
            {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}
