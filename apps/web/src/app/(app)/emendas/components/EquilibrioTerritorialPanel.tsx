'use client';

import { useEffect, useMemo, useState } from 'react';
import { getMapaEquilibrioTerritorial } from '@/app/(app)/actions/emendas';
import type { EquilibrioMunicipio } from '../emendas-v3.types';
import { formatCompactBRL } from '@/lib/utils';
import { ArrowDown, ArrowUp, Loader2 } from 'lucide-react';
import { ExtratoPdfButton } from './ExtratoPdfButton';

type SortKey = 'nome' | 'votos2026' | 'totalDestinado' | 'pedidosEmendaAbertos' | 'destinadoPorVoto';

export function EquilibrioTerritorialPanel({ onFilterMunicipio }: { onFilterMunicipio: (ibge: string) => void }) {
  const [items, setItems] = useState<EquilibrioMunicipio[] | null>(null);
  const [error, setError] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('votos2026');
  const [asc, setAsc] = useState(false);
  const [soZerados, setSoZerados] = useState(false);

  useEffect(() => {
    let alive = true;
    getMapaEquilibrioTerritorial()
      .then((r) => alive && setItems(r))
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : 'Não foi possível carregar o equilíbrio territorial.');
        setItems([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  // "Muitos votos": acima da mediana entre municípios com voto.
  const medianaVotos = useMemo(() => {
    const v = (items ?? []).map((i) => i.votos2026).filter((n) => n > 0).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : 0;
  }, [items]);

  const sorted = useMemo(() => {
    const list = (items ?? []).filter((i) => !soZerados || i.totalDestinado <= 0);
    return [...list].sort((a, b) => {
      const va = a[sortKey];
      const vb = b[sortKey];
      let cmp: number;
      if (sortKey === 'nome') cmp = String(va).localeCompare(String(vb), 'pt-BR');
      else cmp = Number(va ?? -1) - Number(vb ?? -1);
      return asc ? cmp : -cmp;
    });
  }, [items, sortKey, asc, soZerados]);

  function th(key: SortKey, label: string, cls = '') {
    const active = sortKey === key;
    return (
      <th className={cls}>
        <button
          type="button"
          onClick={() => {
            if (active) setAsc(!asc);
            else {
              setSortKey(key);
              setAsc(key === 'nome');
            }
          }}
          className="inline-flex items-center gap-1 uppercase"
        >
          {label}
          {active && (asc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
        </button>
      </th>
    );
  }

  const lacunas = (items ?? []).filter((i) => i.votos2026 >= medianaVotos && medianaVotos > 0 && i.totalDestinado <= 0).length;

  return (
    <div className="card-surface overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 border-b border-[#E2E8F0]">
        <p className="text-xs font-semibold text-slate-800">
          Equilíbrio territorial · votos 2026 × destinado × pedidos abertos
          {lacunas > 0 && (
            <span className="ml-2 text-brand-700">{lacunas} cidade(s) com muitos votos e R$ 0 destinado</span>
          )}
        </p>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={soZerados} onChange={(e) => setSoZerados(e.target.checked)} />
          Só municípios sem destinação
        </label>
      </div>
      {error && <p className="px-3 py-2 text-xs text-brand-700">{error}</p>}
      <div className="overflow-x-auto max-h-[70vh]">
        <table className="table-dense text-xs">
          <thead>
            <tr>
              {th('nome', 'Município')}
              {th('votos2026', 'Votos 2026', 'text-right')}
              {th('totalDestinado', 'Destinado', 'text-right')}
              {th('destinadoPorVoto', 'R$/voto', 'text-right')}
              {th('pedidosEmendaAbertos', 'Pedidos abertos', 'text-center')}
              <th className="text-right">Extrato</th>
            </tr>
          </thead>
          <tbody>
            {items === null ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin inline" /> Carregando 184 municípios…
                </td>
              </tr>
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  Nenhum município para exibir.
                </td>
              </tr>
            ) : (
              sorted.map((m) => {
                const lacuna = medianaVotos > 0 && m.votos2026 >= medianaVotos && m.totalDestinado <= 0;
                return (
                  <tr
                    key={m.ibge}
                    onClick={() => onFilterMunicipio(m.ibge)}
                    className={`cursor-pointer hover:bg-slate-50 ${lacuna ? 'bg-brand-50/60' : ''}`}
                  >
                    <td>
                      <p className="font-semibold text-slate-900">{m.nome}</p>
                      {m.macroRegiao && <p className="text-[10px] text-slate-400">{m.macroRegiao}</p>}
                    </td>
                    <td className="text-right tabular">
                      {m.votos2026.toLocaleString('pt-BR')}
                      {m.pctVotos2026 != null && (
                        <span className="block text-[10px] text-slate-400">{m.pctVotos2026.toFixed(1)}%</span>
                      )}
                    </td>
                    <td className={`text-right tabular font-medium ${m.totalDestinado <= 0 ? 'text-brand-700' : ''}`}>
                      {formatCompactBRL(m.totalDestinado)}
                    </td>
                    <td className="text-right tabular text-slate-600">
                      {m.destinadoPorVoto == null ? '—' : formatCompactBRL(m.destinadoPorVoto)}
                    </td>
                    <td className="text-center tabular">
                      {m.pedidosEmendaAbertos > 0 ? (
                        <span className="font-semibold text-amber-700">{m.pedidosEmendaAbertos}</span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="text-right" onClick={(e) => e.stopPropagation()}>
                      {m.emendasCount > 0 && <ExtratoPdfButton tipo="municipio" id={m.ibge} compact />}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
