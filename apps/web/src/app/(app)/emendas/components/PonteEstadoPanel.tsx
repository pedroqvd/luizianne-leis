'use client';

import { useEffect, useMemo, useState } from 'react';
import { getPautaSecretaria, getPontesEstado } from '@/app/(app)/actions/emendas';
import type { PonteEstadoItem } from '../emendas-v3.types';
import { openPautaSecretariaPdf } from '../emendas-pdf-reports';
import { formatCompactBRL } from '@/lib/utils';
import { ExternalLink, FileText, Hourglass, Loader2 } from 'lucide-react';

const ORGAOS_PADRAO = ['SESA', 'SOP', 'SDA', 'Secult', 'Casa Civil'];

/** Badge "Pago pela União há N dias · Aguardando repasse <órgão>". */
export function PonteEstadoBadge({ item }: { item: Pick<PonteEstadoItem, 'diasNoEstado' | 'orgaoEstadual'> }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
      <Hourglass className="w-3 h-3" />
      {item.diasNoEstado != null ? `Pago pela União há ${item.diasNoEstado} dias` : 'Pago pela União'}
      {' · '}Aguardando repasse {item.orgaoEstadual ?? 'do Estado'}
    </span>
  );
}

export function PonteEstadoPanel({ onOpenEmenda }: { onOpenEmenda: (emendaId: number) => void }) {
  const [items, setItems] = useState<PonteEstadoItem[] | null>(null);
  const [error, setError] = useState('');
  const [orgao, setOrgao] = useState('');
  const [gerando, setGerando] = useState(false);

  useEffect(() => {
    let alive = true;
    getPontesEstado()
      .then((r) => alive && setItems(r))
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : 'Não foi possível carregar as pontes com o Estado.');
        setItems([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const orgaos = useMemo(() => {
    const set = new Set<string>(ORGAOS_PADRAO);
    for (const i of items ?? []) if (i.orgaoEstadual) set.add(i.orgaoEstadual);
    return Array.from(set);
  }, [items]);

  async function gerarPauta() {
    if (!orgao) {
      setError('Selecione o órgão estadual para gerar a pauta.');
      return;
    }
    setGerando(true);
    setError('');
    try {
      const rows = await getPautaSecretaria(orgao);
      if (rows.length === 0) {
        setError(`Nenhuma emenda aguardando repasse de ${orgao}.`);
        return;
      }
      openPautaSecretariaPdf(
        orgao,
        rows.map((r) => ({
          codigoEmenda: r.codigoEmenda ?? `#${r.emendaId}`,
          numeroOb: r.numeroOb,
          dataOb: r.dataOb,
          destinatario: r.destinatario ?? r.municipio ?? '—',
          valorEntrou: r.valorEntrou,
          saldoPendente: r.saldoPendente,
          diasNoEstado: r.diasNoEstado,
        })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao gerar a pauta.');
    } finally {
      setGerando(false);
    }
  }

  const aguardando = (items ?? []).filter((i) => i.saldoPendente > 0);

  return (
    <div className="card-surface overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 border-b border-[#E2E8F0]">
        <p className="text-xs font-semibold text-slate-800">
          Dinheiro federal parado no Estado ({aguardando.length}) ·{' '}
          <span className="text-amber-700">{formatCompactBRL(aguardando.reduce((s, i) => s + i.saldoPendente, 0))}</span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={orgao} onChange={(e) => setOrgao(e.target.value)} className="input text-xs py-1 px-2.5 w-auto">
            <option value="">Órgão estadual…</option>
            {orgaos.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <button type="button" onClick={gerarPauta} disabled={gerando} className="btn-secondary text-xs py-1.5 px-3">
            {gerando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            Pauta de Cobrança por Secretaria (PDF)
          </button>
          <a
            href="https://cearatransparente.ce.gov.br"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:underline"
          >
            <ExternalLink className="w-3 h-3" /> Ceará Transparente
          </a>
        </div>
      </div>
      {error && <p className="px-3 py-2 text-xs text-brand-700">{error}</p>}
      {items === null ? (
        <p className="px-3 py-4 text-xs text-slate-400 inline-flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando repasses pendentes…
        </p>
      ) : aguardando.length === 0 ? (
        <p className="px-3 py-4 text-xs text-slate-400">Nenhuma emenda paga ao Estado aguardando repasse.</p>
      ) : (
        <ul className="divide-y divide-[#E2E8F0] max-h-72 overflow-y-auto">
          {aguardando.map((i) => (
            <li
              key={i.emendaId}
              onClick={() => {
                const id = Number(i.emendaId);
                if (Number.isFinite(id)) onOpenEmenda(id);
              }}
              className="px-3 py-2 text-xs cursor-pointer hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
            >
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 truncate">
                  {i.objeto ?? 'Emenda'}{' '}
                  <span className="text-[10px] font-mono text-slate-400">{i.codigoEmenda ?? `#${i.emendaId}`}</span>
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {i.destinatario ?? i.municipio ?? 'Destino a definir'}
                  {i.numeroOb ? ` · OB ${i.numeroOb}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <PonteEstadoBadge item={i} />
                <span className="tabular font-semibold text-amber-700">{formatCompactBRL(i.saldoPendente)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
