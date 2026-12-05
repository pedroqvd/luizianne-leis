'use client';

import { useState } from 'react';
import { getExtratoInstitucional } from '@/app/(app)/actions/emendas';
import { openExtratoInstitucionalPdf } from '../emendas-pdf-reports';
import { FileText, Loader2 } from 'lucide-react';

/** E1 — Extrato institucional (sem notas internas) em janela A4 imprimível. */
export function ExtratoPdfButton({
  tipo,
  id,
  compact = false,
}: {
  tipo: 'municipio' | 'entidade';
  id: string;
  compact?: boolean;
}) {
  const [loading, setLoading] = useState(false);

  async function gerar(e: React.MouseEvent) {
    e.stopPropagation();
    setLoading(true);
    try {
      const ex = await getExtratoInstitucional({ tipo, id });
      if (ex.linhas.length === 0) {
        alert('Nenhuma emenda da Senadora Luizianne vinculada a este destino.');
        return;
      }
      const sub = [ex.subtitulo, ex.cnpj ? `CNPJ ${ex.cnpj}` : null, ex.municipio && tipo === 'entidade' ? ex.municipio : null]
        .filter(Boolean)
        .join(' · ');
      openExtratoInstitucionalPdf({
        titulo: ex.titulo,
        subtitulo: sub || undefined,
        linhas: ex.linhas.map((l) => ({
          codigo: l.codigoEmenda ?? `#${l.emendaId}`,
          ano: l.ano,
          objeto: l.objeto,
          valorIndicado: l.valorIndicado,
          valorPago: l.valorPago,
          entregas: l.entregas.length ? l.entregas.join('; ') : null,
        })),
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Não foi possível gerar o extrato.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={gerar}
      disabled={loading}
      title="Gerar Extrato PDF"
      className={
        compact
          ? 'inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:underline'
          : 'btn-secondary text-xs py-1.5 px-3'
      }
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
      {compact ? 'PDF' : 'Gerar Extrato PDF'}
    </button>
  );
}
