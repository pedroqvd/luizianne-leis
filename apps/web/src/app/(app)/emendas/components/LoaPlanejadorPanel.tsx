'use client';

import { useEffect, useState } from 'react';
import { getLoaCota, upsertLoaCota } from '@/app/(app)/actions/emendas';
import type { LoaCotaResumo } from '../emendas-v3.types';
import { formatBRL, formatCompactBRL } from '@/lib/utils';
import { CheckCircle2, Loader2 } from 'lucide-react';

function Barra({
  titulo,
  usado,
  alvo,
  cor,
  rodape,
}: {
  titulo: string;
  usado: number;
  alvo: number;
  cor: string;
  rodape: string;
}) {
  const pct = alvo > 0 ? Math.min(100, (usado / alvo) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-800">{titulo}</span>
        <span className="tabular text-slate-600">
          {formatCompactBRL(usado)} / {formatCompactBRL(alvo)} ({pct.toFixed(0)}%)
        </span>
      </div>
      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full ${cor}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[11px] text-slate-500">{rodape}</p>
    </div>
  );
}

export function LoaPlanejadorPanel() {
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = useState(anoAtual + 1);
  const [resumo, setResumo] = useState<LoaCotaResumo | null>(null);
  const [teto, setTeto] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function load(a: number) {
    setLoading(true);
    setMsg(null);
    try {
      const r = await getLoaCota(a);
      setResumo(r);
      setTeto(r.teto > 0 ? String(r.teto) : '');
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Não foi possível carregar a cota LOA.' });
      setResumo(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(ano);
  }, [ano]);

  async function salvar() {
    const v = Number(String(teto).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0) {
      setMsg({ type: 'err', text: 'Informe um teto válido (R$).' });
      return;
    }
    setSaving(true);
    try {
      const res = await upsertLoaCota(ano, v);
      if (!res.ok) setMsg({ type: 'err', text: res.error ?? 'Erro ao salvar teto.' });
      else {
        await load(ano);
        setMsg({ type: 'ok', text: 'Teto atualizado.' });
      }
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Erro ao salvar teto.' });
    } finally {
      setSaving(false);
    }
  }

  const metade = resumo ? resumo.teto / 2 : 0;

  return (
    <div className="card-surface p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-slate-900">Planejador da Cota LOA</p>
          <p className="text-[11px] text-slate-500">
            Emendas individuais: mínimo de 50% para Ações e Serviços Públicos de Saúde (ASPS).
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="section-label">Ano da LOA</span>
            <select value={ano} onChange={(e) => setAno(Number(e.target.value))} className="input text-xs py-1.5 w-auto">
              {[anoAtual - 1, anoAtual, anoAtual + 1, anoAtual + 2].map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="section-label">Teto total (R$)</span>
            <input
              value={teto}
              onChange={(e) => setTeto(e.target.value)}
              inputMode="decimal"
              className="input text-xs py-1.5 w-40 tabular"
              placeholder="Ex.: 37000000"
            />
          </label>
          <button type="button" onClick={salvar} disabled={saving} className="btn-primary text-xs py-2 px-3">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Salvar teto
          </button>
        </div>
      </div>

      {msg && <p className={`text-xs ${msg.type === 'ok' ? 'text-emerald-700' : 'text-brand-700'}`}>{msg.text}</p>}

      {loading ? (
        <p className="text-xs text-slate-400 inline-flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Calculando cota…
        </p>
      ) : resumo && !resumo.configurado ? (
        <p className="text-xs text-slate-500">
          Teto de {ano} ainda não configurado. Já indicado: <strong>{formatBRL(resumo.indicadoTotal)}</strong>.
        </p>
      ) : resumo ? (
        <div className="space-y-4">
          <Barra
            titulo="Mínimo 50% Saúde (ASPS)"
            usado={resumo.indicadoSaude}
            alvo={resumo.minimoSaude || metade}
            cor={resumo.faltaSaudeParaMinimo > 0 ? 'bg-amber-500' : 'bg-emerald-500'}
            rodape={
              resumo.faltaSaudeParaMinimo > 0
                ? `Faltam ${formatBRL(resumo.faltaSaudeParaMinimo)} em Saúde para cumprir o mínimo constitucional.`
                : 'Mínimo constitucional de Saúde atingido.'
            }
          />
          <Barra
            titulo="50% Demais Áreas"
            usado={resumo.indicadoDemais}
            alvo={metade}
            cor={resumo.saldoLivreDemais < 0 ? 'bg-brand-600' : 'bg-sky-500'}
            rodape={`Saldo livre para demais áreas: ${formatBRL(resumo.saldoLivreDemais)}.`}
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="stat-card py-2">
              <p className="section-label">Teto</p>
              <p className="font-bold tabular">{formatCompactBRL(resumo.teto)}</p>
            </div>
            <div className="stat-card py-2">
              <p className="section-label">Indicado</p>
              <p className="font-bold tabular">{formatCompactBRL(resumo.indicadoTotal)}</p>
              <p className="text-[10px] text-slate-500">{resumo.percentualUtilizado.toFixed(0)}% do teto</p>
            </div>
            <div className="stat-card py-2">
              <p className="section-label">Saúde</p>
              <p className="font-bold tabular text-emerald-700">{resumo.percentualSaude.toFixed(0)}%</p>
            </div>
            <div className="stat-card py-2">
              <p className="section-label">Saldo total</p>
              <p className="font-bold tabular">{formatCompactBRL(resumo.saldoTotal)}</p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
