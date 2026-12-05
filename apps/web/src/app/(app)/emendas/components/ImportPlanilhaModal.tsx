'use client';

import { useMemo, useState } from 'react';
import { importEmendasPlanilha } from '@/app/(app)/actions/emendas';
import type { PlanilhaEmendaRow } from '../emendas-v3.types';
import {
  draftToPlanilhaEmendaRow,
  mapPlanilhaToEmendas,
  parseXlsxFile,
  type XlsxSheet,
} from '../emendas-xlsx-parser';
import { formatBRL } from '@/lib/utils';
import { Loader2, Upload, X } from 'lucide-react';

const AUTORIA_CODES = new Set([
  'individual_luizianne',
  'bancada_apoiada_luizianne',
  'comissao_apoiada_luizianne',
  'articulacao_apoiada_luizianne',
]);

/**
 * Regra "100% origem na Luizianne": coluna de autor vazia → individual da Luizianne;
 * nome contendo LUIZIANNE → individual; código interno válido → mantém; outro autor → linha descartada.
 */
function resolveAutoria(autor: string | null | undefined): { ok: boolean; code: string | null } {
  const a = (autor ?? '').trim();
  if (!a) return { ok: true, code: null };
  if (AUTORIA_CODES.has(a)) return { ok: true, code: a };
  if (a.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().includes('LUIZIANNE'))
    return { ok: true, code: 'individual_luizianne' };
  return { ok: false, code: null };
}

export function ImportPlanilhaModal({ onClose, onImported }: { onClose: () => void; onImported: (msg: string) => void }) {
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<XlsxSheet[]>([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [anoPadrao, setAnoPadrao] = useState(String(new Date().getFullYear()));
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [resultErros, setResultErros] = useState<string[]>([]);

  async function handleFile(file: File) {
    setParsing(true);
    setError('');
    setResultErros([]);
    setFileName(file.name);
    try {
      const res = await parseXlsxFile(file);
      const nonEmpty = res.sheets.filter((s) => s.rows.length > 0);
      if (nonEmpty.length === 0) throw new Error('A planilha não tem linhas com dados.');
      setSheets(nonEmpty);
      setSheetIdx(0);
    } catch (e) {
      setSheets([]);
      setError(e instanceof Error ? e.message : 'Não foi possível ler o arquivo .xlsx.');
    } finally {
      setParsing(false);
    }
  }

  const sheet = sheets[sheetIdx];

  const preview = useMemo(() => {
    if (!sheet) return { rows: [] as PlanilhaEmendaRow[], descartadas: [] as string[] };
    const drafts = mapPlanilhaToEmendas(sheet.headers, sheet.rows);
    const ano = Number(anoPadrao) || null;
    const rows: PlanilhaEmendaRow[] = [];
    const descartadas: string[] = [];
    drafts.forEach((d, i) => {
      const aut = resolveAutoria(d.autor);
      if (!aut.ok) {
        descartadas.push(`Linha ${i + 2}: autor "${d.autor}" não é a Senadora Luizianne — ignorada.`);
        return;
      }
      const r = draftToPlanilhaEmendaRow({ ...d, autor: aut.code }, ano);
      if (!r) {
        descartadas.push(`Linha ${i + 2}: sem ano identificado.`);
        return;
      }
      rows.push(r);
    });
    return { rows, descartadas };
  }, [sheet, anoPadrao]);

  async function gravar() {
    if (preview.rows.length === 0) {
      setError('Nenhuma linha válida para importar.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await importEmendasPlanilha(preview.rows);
      setResultErros(res.erros);
      if (res.ok || res.inseridas + res.atualizadas > 0) {
        onImported(
          `${res.inseridas} inserida(s) e ${res.atualizadas} atualizada(s)${res.erros.length ? ` · ${res.erros.length} aviso(s)` : ''}. Recarregando dados…`,
        );
      } else {
        setError(res.erros[0] ?? 'Nenhuma linha foi importada.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao importar planilha.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onClick={onClose}>
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-[#E2E8F0] shadow-popover p-5 space-y-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Importar planilha .xlsx (SIOP / gabinete)</h2>
            <p className="text-slate-500">
              Confira as colunas e linhas reconhecidas antes de gravar. Só entram emendas de origem/apoio da Senadora Luizianne.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="btn-secondary text-xs py-2 px-3 cursor-pointer">
            {parsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            {fileName || 'Escolher arquivo .xlsx'}
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              disabled={parsing}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = '';
              }}
            />
          </label>
          {sheets.length > 1 && (
            <label className="space-y-1">
              <span className="section-label">Aba</span>
              <select value={sheetIdx} onChange={(e) => setSheetIdx(Number(e.target.value))} className="input text-xs py-1.5 w-auto">
                {sheets.map((s, i) => (
                  <option key={s.name + i} value={i}>
                    {s.name} ({s.rows.length})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="space-y-1">
            <span className="section-label">Ano padrão (se faltar)</span>
            <input value={anoPadrao} onChange={(e) => setAnoPadrao(e.target.value)} className="input text-xs py-1.5 w-24" />
          </label>
        </div>

        {sheet && (
          <>
            <div>
              <p className="section-label mb-1">Colunas encontradas ({sheet.headers.length})</p>
              <div className="flex flex-wrap gap-1">
                {sheet.headers.map((h) => (
                  <span key={h} className="rounded border border-[#E2E8F0] bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600">
                    {h}
                  </span>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] overflow-x-auto max-h-72">
              <table className="table-dense text-xs">
                <thead>
                  <tr>
                    <th>Ano</th>
                    <th>Código</th>
                    <th>Objeto</th>
                    <th>Município</th>
                    <th>Beneficiário</th>
                    <th>Área</th>
                    <th className="text-right">Indicado</th>
                    <th className="text-right">Pago</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 50).map((r, i) => (
                    <tr key={i}>
                      <td className="tabular">{r.ano}</td>
                      <td className="font-mono text-[10px]">{r.codigoEmenda ?? r.numeroEmenda ?? '—'}</td>
                      <td className="max-w-[220px] truncate">{r.objeto || <span className="text-brand-700">sem objeto</span>}</td>
                      <td>{r.municipio ?? '—'}</td>
                      <td className="max-w-[180px] truncate">{r.entidadeNome ?? '—'}</td>
                      <td>{r.setor ?? '—'}</td>
                      <td className="text-right tabular">{formatBRL(r.valorIndicado)}</td>
                      <td className="text-right tabular">{r.valorPago != null ? formatBRL(r.valorPago) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-slate-600">
              {preview.rows.length} linha(s) prontas para gravar
              {preview.rows.length > 50 ? ' (pré-visualizando 50)' : ''}
              {preview.descartadas.length > 0 && (
                <span className="text-amber-700"> · {preview.descartadas.length} descartada(s)</span>
              )}
            </p>
            {preview.descartadas.length > 0 && (
              <ul className="max-h-24 overflow-y-auto list-disc pl-4 text-[11px] text-amber-800">
                {preview.descartadas.slice(0, 30).map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
          </>
        )}

        {error && <p className="text-brand-700">{error}</p>}
        {resultErros.length > 0 && (
          <ul className="max-h-24 overflow-y-auto list-disc pl-4 text-[11px] text-amber-800">
            {resultErros.slice(0, 30).map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        )}

        <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
          <button type="button" onClick={onClose} className="btn-secondary text-xs py-2 px-3">
            Cancelar
          </button>
          <button
            type="button"
            onClick={gravar}
            disabled={saving || preview.rows.length === 0}
            className="btn-primary text-xs py-2 px-3"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Gravar {preview.rows.length} linha(s)
          </button>
        </div>
      </div>
    </div>
  );
}
