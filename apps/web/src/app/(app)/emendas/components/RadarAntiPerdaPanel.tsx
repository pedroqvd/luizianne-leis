'use client';

import { useEffect, useMemo, useState } from 'react';
import { getRadarAntiPerda } from '@/app/(app)/actions/emendas';
import type { RadarItem, RadarNivel } from '../emendas-v3.types';
import { formatCompactBRL, formatDateBR } from '@/lib/utils';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';

const NIVEL_META: Record<RadarNivel, { label: string; style: string; dot: string }> = {
  critico: { label: 'Crítico', style: 'bg-brand-50 text-brand-700 border-brand-200', dot: 'bg-brand-600' },
  alto: { label: 'Alto', style: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500' },
  medio: { label: 'Médio', style: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-400' },
};

export function RadarAntiPerdaPanel({ onOpenEmenda }: { onOpenEmenda: (emendaId: number) => void }) {
  const [items, setItems] = useState<RadarItem[] | null>(null);
  const [error, setError] = useState('');
  const [nivel, setNivel] = useState<RadarNivel | ''>('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setItems(await getRadarAntiPerda());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar o Radar Anti-Perda.');
      setItems((prev) => prev ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const counts = useMemo(() => {
    const c: Record<RadarNivel, { n: number; valor: number }> = {
      critico: { n: 0, valor: 0 },
      alto: { n: 0, valor: 0 },
      medio: { n: 0, valor: 0 },
    };
    for (const i of items ?? []) {
      c[i.nivel].n++;
      c[i.nivel].valor += Math.max(i.valorIndicado - i.valorPago, 0);
    }
    return c;
  }, [items]);

  const visible = (items ?? []).filter((i) => !nivel || i.nivel === nivel);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {(['critico', 'alto', 'medio'] as RadarNivel[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setNivel(nivel === k ? '' : k)}
            className={`stat-card py-3 text-left ${nivel === k ? 'ring-2 ring-brand-500' : ''}`}
          >
            <p className="section-label inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${NIVEL_META[k].dot}`} /> Risco {NIVEL_META[k].label}
            </p>
            <p className="text-lg font-bold text-slate-900 tabular mt-1">{counts[k].n}</p>
            <p className="text-[10px] text-slate-500">{formatCompactBRL(counts[k].valor)} em jogo</p>
          </button>
        ))}
      </div>

      <div className="card-surface overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-[#E2E8F0]">
          <p className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Emendas com risco de perda (RAP, cancelamento, impedimentos, prazos)
          </p>
          <button type="button" onClick={load} disabled={loading} className="text-[11px] text-brand-700 inline-flex items-center gap-1">
            {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />} Atualizar
          </button>
        </div>
        {error && <p className="px-3 py-2 text-xs text-brand-700">{error}</p>}
        <div className="overflow-x-auto">
          <table className="table-dense text-xs">
            <thead>
              <tr>
                <th>Risco</th>
                <th>Emenda</th>
                <th>Destino</th>
                <th>Motivos</th>
                <th className="text-right">Indicado / Pago</th>
                <th className="text-center">Prazo</th>
              </tr>
            </thead>
            <tbody>
              {items === null ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin inline" /> Carregando radar…
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Nenhuma emenda em risco {nivel ? `no nível ${NIVEL_META[nivel].label.toLowerCase()}` : ''}. Bom sinal.
                  </td>
                </tr>
              ) : (
                visible.map((i) => (
                  <tr
                    key={i.emendaId}
                    onClick={() => {
                      const id = Number(i.emendaId);
                      if (Number.isFinite(id)) onOpenEmenda(id);
                    }}
                    className="cursor-pointer hover:bg-slate-50 align-top"
                  >
                    <td>
                      <span className={`inline-block border rounded-full px-2 py-0.5 text-[10px] font-semibold ${NIVEL_META[i.nivel].style}`}>
                        {NIVEL_META[i.nivel].label}
                      </span>
                    </td>
                    <td className="max-w-[240px]">
                      <p className="font-semibold text-slate-900 truncate">{i.objeto ?? 'Emenda'}</p>
                      <p className="text-[10px] text-slate-400 font-mono">
                        {i.ano} · {i.codigoEmenda ?? `#${i.emendaId}`}
                      </p>
                    </td>
                    <td className="text-slate-600 max-w-[180px] truncate">
                      {i.destinatario ?? i.municipio ?? '—'}
                    </td>
                    <td className="max-w-[280px]">
                      <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                        {i.motivos.map((m, idx) => (
                          <li key={idx}>{m}</li>
                        ))}
                      </ul>
                    </td>
                    <td className="text-right tabular">
                      {formatCompactBRL(i.valorIndicado)}
                      <span className="block text-[10px] text-emerald-700">{formatCompactBRL(i.valorPago)} pago</span>
                    </td>
                    <td className="text-center tabular">
                      {i.diasParaPrazo == null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span className={i.diasParaPrazo < 0 ? 'text-brand-700 font-semibold' : i.diasParaPrazo <= 30 ? 'text-amber-700 font-semibold' : ''}>
                          {i.diasParaPrazo < 0 ? `vencido há ${Math.abs(i.diasParaPrazo)}d` : `${i.diasParaPrazo}d`}
                          {i.prazoRegularizacao && (
                            <span className="block text-[10px] text-slate-400 font-normal">{formatDateBR(i.prazoRegularizacao)}</span>
                          )}
                        </span>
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
