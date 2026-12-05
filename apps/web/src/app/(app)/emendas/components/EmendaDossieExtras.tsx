'use client';

import { useEffect, useState } from 'react';
import {
  addRepasseParcela,
  deleteRepasseParcela,
  getCobrancaRegularizacao,
  getEmendaTimeline,
  listRepasseParcelas,
  updateEmendaChecklist,
  updateEmendaSaude,
} from '@/app/(app)/actions/emendas';
import {
  EMPTY_IMPEDIMENTO_CHECKLIST,
  IMPEDIMENTO_CHECKLIST_LABELS,
  SAUDE_SUBCLASSE_LABELS,
  type ImpedimentoChecklist,
  type RepasseParcela,
  type SaudeSubclasse,
  type TimelineMarco,
} from '../emendas-v3.types';
import { formatBRL, formatDateBR } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  MinusCircle,
  Plus,
  Trash2,
} from 'lucide-react';

const CEARA_TRANSPARENTE_URL = 'https://cearatransparente.ce.gov.br';

function errMsg(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/* ============================================================================
   E4 — Trilha de 6 marcos (topo do dossiê)
   ============================================================================ */
export function EmendaTimelineTrail({ emendaId }: { emendaId: number }) {
  const [marcos, setMarcos] = useState<TimelineMarco[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    getEmendaTimeline(String(emendaId))
      .then((m) => alive && setMarcos(m))
      .catch((e) => alive && setError(errMsg(e, 'Não foi possível carregar a trilha da emenda.')));
    return () => {
      alive = false;
    };
  }, [emendaId]);

  if (error) return <p className="text-[11px] text-slate-400">{error}</p>;
  if (!marcos)
    return (
      <p className="text-[11px] text-slate-400 inline-flex items-center gap-1.5">
        <Loader2 className="w-3 h-3 animate-spin" /> Carregando trilha da emenda…
      </p>
    );
  if (marcos.length === 0) return null;

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-[#FAFAFA] p-3">
      <p className="section-label mb-2">Trilha da emenda</p>
      <ol className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {marcos.map((m) => {
          const Icon = m.status === 'concluido' ? CheckCircle2 : m.status === 'nao_aplica' ? MinusCircle : Circle;
          const color =
            m.status === 'concluido'
              ? 'text-emerald-600'
              : m.status === 'nao_aplica'
                ? 'text-slate-300'
                : 'text-amber-500';
          return (
            <li key={m.marco} className="flex flex-col items-start gap-0.5" title={m.detalhe ?? undefined}>
              <Icon className={`w-4 h-4 ${color}`} />
              <span className={`text-[10.5px] font-semibold leading-tight ${m.status === 'nao_aplica' ? 'text-slate-400' : 'text-slate-800'}`}>
                {m.titulo}
              </span>
              <span className="text-[10px] text-slate-500 tabular">
                {m.status === 'nao_aplica' ? 'Não se aplica' : m.data ? formatDateBR(m.data) : 'Pendente'}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ============================================================================
   M2 — Checklist de impedimentos + data-limite + Cobrar Regularização
   ============================================================================ */
export function EmendaChecklistImpedimentos({
  emendaId,
  initialChecklist,
  initialPrazo,
  initialObservacao,
}: {
  emendaId: number;
  initialChecklist?: Partial<ImpedimentoChecklist> | null;
  initialPrazo?: string | null;
  initialObservacao?: string | null;
}) {
  const [checklist, setChecklist] = useState<ImpedimentoChecklist>({
    ...EMPTY_IMPEDIMENTO_CHECKLIST,
    ...(initialChecklist ?? {}),
  });
  const [prazo, setPrazo] = useState<string>(initialPrazo ? String(initialPrazo).slice(0, 10) : '');
  const [obs, setObs] = useState<string>(initialObservacao ?? '');
  const [saving, setSaving] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [minuta, setMinuta] = useState<string | null>(null);

  const pendentes = (Object.keys(IMPEDIMENTO_CHECKLIST_LABELS) as Array<keyof ImpedimentoChecklist>).filter(
    (k) => !checklist[k],
  );

  async function salvar() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await updateEmendaChecklist(String(emendaId), {
        checklist,
        prazoRegularizacao: prazo || null,
        observacao: obs || undefined,
      });
      setMsg(res.ok ? { type: 'ok', text: 'Checklist salvo.' } : { type: 'err', text: res.error ?? 'Erro ao salvar checklist.' });
    } catch (e) {
      setMsg({ type: 'err', text: errMsg(e, 'Erro ao salvar checklist.') });
    } finally {
      setSaving(false);
    }
  }

  async function cobrar() {
    setCobrando(true);
    setMsg(null);
    try {
      const c = await getCobrancaRegularizacao(String(emendaId));
      if (c.whatsappUrl) {
        window.open(c.whatsappUrl, '_blank', 'noopener,noreferrer');
        setMsg({ type: 'ok', text: `WhatsApp aberto para ${c.contatoNome ?? 'o contato'}.` });
      } else {
        try {
          await navigator.clipboard.writeText(c.mensagem);
          setMsg({ type: 'ok', text: 'Sem telefone cadastrado: minuta copiada para a área de transferência.' });
        } catch {
          setMsg({ type: 'ok', text: 'Sem telefone cadastrado: copie a minuta abaixo.' });
        }
        setMinuta(c.mensagem);
      }
    } catch (e) {
      setMsg({ type: 'err', text: errMsg(e, 'Não foi possível gerar a cobrança.') });
    } finally {
      setCobrando(false);
    }
  }

  return (
    <div className="rounded-lg border border-[#E2E8F0] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Radar Anti-Perda · Impedimentos técnicos
        </p>
        <span className={`text-[10px] font-semibold ${pendentes.length ? 'text-amber-700' : 'text-emerald-700'}`}>
          {pendentes.length ? `${pendentes.length} pendente(s)` : 'Tudo regular'}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {(Object.keys(IMPEDIMENTO_CHECKLIST_LABELS) as Array<keyof ImpedimentoChecklist>).map((k) => (
          <label key={k} className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={checklist[k]}
              onChange={(e) => setChecklist((c) => ({ ...c, [k]: e.target.checked }))}
            />
            {IMPEDIMENTO_CHECKLIST_LABELS[k]}
          </label>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="section-label">Data-limite de regularização</span>
          <input type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} className="input text-xs py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="section-label">Observação</span>
          <input
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            className="input text-xs py-1.5"
            placeholder="Ex.: CAUC com pendência no SIAFI"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={salvar} disabled={saving} className="btn-secondary text-xs py-1.5 px-3">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          Salvar checklist
        </button>
        <button
          type="button"
          onClick={cobrar}
          disabled={cobrando}
          className="btn-secondary text-xs py-1.5 px-3 text-emerald-700"
        >
          {cobrando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
          Cobrar Regularização
        </button>
        {msg && (
          <span className={`text-[11px] ${msg.type === 'ok' ? 'text-emerald-700' : 'text-brand-700'}`}>{msg.text}</span>
        )}
      </div>
      {minuta && (
        <div className="rounded-md bg-slate-50 border border-[#E2E8F0] p-2 space-y-1">
          <div className="flex items-center justify-between">
            <span className="section-label">Minuta de cobrança</span>
            <button
              type="button"
              className="text-[11px] text-brand-700 inline-flex items-center gap-1"
              onClick={() => navigator.clipboard?.writeText(minuta).catch(() => undefined)}
            >
              <Copy className="w-3 h-3" /> Copiar
            </button>
          </div>
          <pre className="whitespace-pre-wrap text-[11px] text-slate-700 font-sans">{minuta}</pre>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   M3 — Parcelas de repasse estadual (1ª, 2ª, 3ª...) — nunca sobrescreve
   ============================================================================ */
export function EmendaParcelasEstado({
  emendaId,
  valorEntrouEstado,
}: {
  emendaId: number;
  valorEntrouEstado?: number;
}) {
  const [parcelas, setParcelas] = useState<RepasseParcela[] | null>(null);
  const [error, setError] = useState('');
  const [valor, setValor] = useState('');
  const [data, setData] = useState('');
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      setParcelas(await listRepasseParcelas(String(emendaId)));
    } catch (e) {
      setError(errMsg(e, 'Não foi possível carregar as parcelas.'));
      setParcelas([]);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emendaId]);

  const total = (parcelas ?? []).reduce((s, p) => s + Number(p.valor || 0), 0);
  const proxima = (parcelas ?? []).reduce((m, p) => Math.max(m, p.numeroParcela), 0) + 1;

  async function adicionar() {
    const v = Number(String(valor).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0) return setError('Informe um valor válido.');
    if (!data) return setError('Informe a data do pagamento estadual.');
    setBusy(true);
    setError('');
    try {
      const res = await addRepasseParcela({
        emendaId: String(emendaId),
        numeroParcela: proxima,
        valor: v,
        dataPagamento: data,
        observacao: obs || undefined,
      });
      if (!res.ok) setError(res.error ?? 'Erro ao registrar parcela.');
      else {
        setValor('');
        setData('');
        setObs('');
        await load();
      }
    } catch (e) {
      setError(errMsg(e, 'Erro ao registrar parcela.'));
    } finally {
      setBusy(false);
    }
  }

  async function remover(id: string) {
    if (!window.confirm('Remover esta parcela do registro?')) return;
    setBusy(true);
    try {
      const res = await deleteRepasseParcela(id);
      if (!res.ok) setError(res.error ?? 'Erro ao remover parcela.');
      else await load();
    } catch (e) {
      setError(errMsg(e, 'Erro ao remover parcela.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-slate-800">Parcelas repassadas pelo Estado</p>
        <a
          href={CEARA_TRANSPARENTE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:underline"
        >
          <ExternalLink className="w-3 h-3" /> Ceará Transparente
        </a>
      </div>
      {parcelas === null ? (
        <p className="text-[11px] text-slate-400 inline-flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin" /> Carregando parcelas…
        </p>
      ) : parcelas.length === 0 ? (
        <p className="text-[11px] text-slate-500">Nenhuma parcela estadual registrada.</p>
      ) : (
        <ul className="divide-y divide-amber-100">
          {parcelas.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-slate-700">
                <strong>{p.numeroParcela}ª parcela</strong> · {formatDateBR(p.dataPagamento)}
                {p.destinoNome ? ` · ${p.destinoNome}` : ''}
                {p.observacao ? <span className="text-slate-400"> · {p.observacao}</span> : null}
              </span>
              <span className="flex items-center gap-2">
                <strong className="tabular text-emerald-700">{formatBRL(p.valor)}</strong>
                <button
                  type="button"
                  onClick={() => remover(p.id)}
                  disabled={busy}
                  className="text-slate-400 hover:text-brand-600"
                  title="Remover parcela"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-slate-600 tabular">
        Total repassado: <strong>{formatBRL(total)}</strong>
        {valorEntrouEstado && valorEntrouEstado > 0 ? (
          <> · Saldo no Estado: <strong className="text-amber-700">{formatBRL(Math.max(0, valorEntrouEstado - total))}</strong></>
        ) : null}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5 items-end">
        <input
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          placeholder={`Valor da ${proxima}ª parcela`}
          className="input text-xs py-1.5"
          inputMode="decimal"
        />
        <input type="date" value={data} onChange={(e) => setData(e.target.value)} className="input text-xs py-1.5" />
        <input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Observação / OB estadual" className="input text-xs py-1.5" />
        <button type="button" onClick={adicionar} disabled={busy} className="btn-secondary text-xs py-1.5 px-3">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} Adicionar
        </button>
      </div>
      {error && <p className="text-[11px] text-brand-700">{error}</p>}
    </div>
  );
}

/* ============================================================================
   E3 — Campos de Saúde (subclasse, CNES, Portaria GM/MS)
   ============================================================================ */
export function EmendaSaudeCampos({
  emendaId,
  initialSubclasse,
  initialCnes,
  initialPortaria,
}: {
  emendaId: number;
  initialSubclasse?: string | null;
  initialCnes?: string | null;
  initialPortaria?: string | null;
}) {
  const [subclasse, setSubclasse] = useState<string>(initialSubclasse ?? '');
  const [cnes, setCnes] = useState(initialCnes ?? '');
  const [portaria, setPortaria] = useState(initialPortaria ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function salvar() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await updateEmendaSaude(String(emendaId), {
        subclasse: (subclasse || null) as SaudeSubclasse | null,
        cnes: cnes.trim() || null,
        portariaGmMs: portaria.trim() || null,
      });
      setMsg(res.ok ? { type: 'ok', text: 'Dados de saúde salvos.' } : { type: 'err', text: res.error ?? 'Erro ao salvar.' });
    } catch (e) {
      setMsg({ type: 'err', text: errMsg(e, 'Erro ao salvar dados de saúde.') });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-[#E2E8F0] p-3 space-y-2">
      <p className="font-semibold text-slate-800">Saúde · Classificação (Fundo Nacional de Saúde)</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="section-label">Subclasse</span>
          <select value={subclasse} onChange={(e) => setSubclasse(e.target.value)} className="input text-xs py-1.5">
            <option value="">— Selecione —</option>
            {(Object.keys(SAUDE_SUBCLASSE_LABELS) as SaudeSubclasse[]).map((k) => (
              <option key={k} value={k}>
                {SAUDE_SUBCLASSE_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="section-label">CNES</span>
          <input
            value={cnes}
            onChange={(e) => setCnes(e.target.value.replace(/\D/g, '').slice(0, 7))}
            className="input text-xs py-1.5 font-mono"
            placeholder="0000000"
          />
        </label>
        <label className="space-y-1">
          <span className="section-label">Portaria GM/MS</span>
          <input
            value={portaria}
            onChange={(e) => setPortaria(e.target.value)}
            className="input text-xs py-1.5"
            placeholder="Ex.: 1.234/2026"
          />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={salvar} disabled={saving} className="btn-secondary text-xs py-1.5 px-3">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          Salvar dados de saúde
        </button>
        {msg && (
          <span className={`text-[11px] ${msg.type === 'ok' ? 'text-emerald-700' : 'text-brand-700'}`}>{msg.text}</span>
        )}
      </div>
    </div>
  );
}
