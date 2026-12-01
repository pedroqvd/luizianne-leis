'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { clientApi } from '@/lib/client-api';
import { formatCompactBRL, formatDateBR } from '@/lib/utils';
import { openTravelDossier } from './travel-dossier';
import {
  X,
  Landmark,
  Building2,
  Loader2,
  ArrowUpRight,
  Pencil,
  Plus,
  Printer,
  Lock,
} from 'lucide-react';

const STAGE: Record<string, string> = {
  aguardando_plano: 'Aguardando plano',
  em_licitacao: 'Em licitação',
  em_execucao: 'Em execução',
  entregue_inaugurado: 'Entregue',
  travado_pendencia: 'Com entrave',
};

function Block({
  icon,
  title,
  stakeholders,
  block,
  onEdit,
  onNew,
  emptyLabel,
}: {
  icon: React.ReactNode;
  title: string;
  stakeholders: any[];
  block: { demands: any[]; emendas: any[]; presences: any[] };
  onEdit: (s: any) => void;
  onNew: () => void;
  emptyLabel: string;
}) {
  return (
    <div className="rounded-xl border border-[#E2E8F0] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">{title}</h3>
        </div>
        <button type="button" onClick={onNew} className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline">
          <Plus className="w-3 h-3" /> Adicionar
        </button>
      </div>

      {stakeholders.length === 0 ? (
        <p className="text-xs text-slate-400">{emptyLabel}</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {stakeholders.map((s) => (
            <div key={s.id} className="py-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">{s.short_name || s.name}</p>
                <p className="text-[11px] text-slate-500 truncate">
                  {[s.leader_name, s.party].filter(Boolean).join(' · ') || s.sub_type || '—'}
                </p>
                {s.confidential_notes && (
                  <p className="text-[11px] text-amber-700 flex items-center gap-1 mt-0.5">
                    <Lock className="w-3 h-3" /> {s.confidential_notes}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] tabular text-slate-500">
                  {s.meetings_count ?? 0} enc. · {s.demands_count ?? 0} ped.
                </span>
                <button type="button" onClick={() => onEdit(s)} className="p-1 text-slate-400 hover:text-slate-700" title="Editar">
                  <Pencil className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {block.presences.length > 0 && (
        <div>
          <p className="section-label mb-1">Reuniões ({block.presences.length})</p>
          <ul className="space-y-1">
            {block.presences.slice(0, 5).map((p) => (
              <li key={p.id} className="text-xs text-slate-700">
                <span className="tabular text-slate-500">{formatDateBR(p.date)}</span> ·{' '}
                {(p.attendees ?? []).map((a: any) => a.name).filter(Boolean).slice(0, 3).join(', ') ||
                  p.title ||
                  'Atendimento'}
              </li>
            ))}
          </ul>
        </div>
      )}

      {block.demands.length > 0 && (
        <div>
          <p className="section-label mb-1">Demandas ({block.demands.length})</p>
          <ul className="space-y-1">
            {block.demands.slice(0, 5).map((d) => (
              <li key={d.id}>
                <Link href={`/demandas?id=${d.id}`} className="text-xs text-slate-700 hover:text-brand-700 flex justify-between gap-2">
                  <span className="truncate">{d.title}</span>
                  <span className="text-[11px] text-slate-400 shrink-0">{d.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {block.emendas.length > 0 && (
        <div>
          <p className="section-label mb-1">Emendas ({block.emendas.length})</p>
          <ul className="space-y-1">
            {block.emendas.slice(0, 5).map((e) => (
              <li key={e.id} className="text-xs text-slate-700 flex justify-between gap-2">
                <span className="truncate">
                  {e.ano} · {e.codigo_emenda ?? e.numero_emenda}
                </span>
                <span className="shrink-0 tabular text-emerald-700">
                  {formatCompactBRL(e.valor_pago)}
                  {e.execution_stage ? ` · ${STAGE[e.execution_stage] ?? ''}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function MunicipioDrawer({
  mun,
  onClose,
  onEdit,
  onNew,
  refreshKey,
}: {
  mun: any;
  onClose: () => void;
  onEdit: (stakeholder: any) => void;
  onNew: (type: 'prefeitura' | 'instituicao_publica') => void;
  refreshKey: number;
}) {
  const [dossier, setDossier] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    clientApi<any>(`/territorio/municipios/${mun.ibge_code}`)
      .then((d) => alive && setDossier(d))
      .catch((e) => alive && setError(e?.message ?? 'Não foi possível carregar o dossiê.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [mun.ibge_code, refreshKey]);

  const pref = dossier?.bloco_prefeitura;
  const inst = dossier?.bloco_instituicoes;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/20 backdrop-blur-[1px]" onClick={onClose}>
      <div
        className="w-full max-w-xl bg-white h-full border-l border-[#E2E8F0] shadow-popover overflow-y-auto p-5 sm:p-6 space-y-4 animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {mun.macro_region} · IBGE {mun.ibge_code}
            </span>
            <h2 className="text-xl font-semibold text-slate-900 mt-0.5">{mun.name}</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular">
              <strong className="text-slate-900">
                {Number(mun.votes_senado_2026 ?? 0).toLocaleString('pt-BR')}
              </strong>{' '}
              votos em 2026
              {mun.pct_senado_2026 ? ` · ${mun.pct_senado_2026}%` : ''}
              {mun.rank_senado_2026 ? ` · ${mun.rank_senado_2026}º` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!dossier}
            onClick={() => openTravelDossier('interna', mun, dossier)}
            className="btn-secondary text-xs py-1.5 px-3"
            title="Com notas reservadas e pendências"
          >
            <Printer className="w-3.5 h-3.5" /> Ficha Interna
          </button>
          <button
            type="button"
            disabled={!dossier}
            onClick={() => openTravelDossier('institucional', mun, dossier)}
            className="btn-secondary text-xs py-1.5 px-3"
            title="Versão limpa, sem conteúdo sigiloso"
          >
            <Printer className="w-3.5 h-3.5" /> Ficha Institucional
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex justify-center text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : error ? (
          <p className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">{error}</p>
        ) : (
          <>
            <Block
              icon={<Landmark className="w-4 h-4 text-brand-600" />}
              title="Prefeitura"
              stakeholders={pref?.stakeholder ? [pref.stakeholder] : []}
              block={pref ?? { demands: [], emendas: [], presences: [] }}
              onEdit={onEdit}
              onNew={() => onNew('prefeitura')}
              emptyLabel={`Prefeitura de ${mun.name} ainda não cadastrada.`}
            />
            <Block
              icon={<Building2 className="w-4 h-4 text-slate-700" />}
              title="Instituições e lideranças"
              stakeholders={inst?.stakeholders ?? []}
              block={inst ?? { demands: [], emendas: [], presences: [] }}
              onEdit={onEdit}
              onNew={() => onNew('instituicao_publica')}
              emptyLabel="Nenhuma instituição cadastrada neste município."
            />
          </>
        )}

        <div className="flex items-center justify-between pt-1">
          <Link href={`/demandas?municipio=${mun.ibge_code}`} className="btn-secondary text-xs">
            Demandas <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
          <Link href={`/emendas?municipio=${mun.ibge_code}`} className="btn-secondary text-xs">
            Emendas <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
          <Link href={`/presenca?municipio=${mun.ibge_code}`} className="btn-primary text-xs">
            Presenças
          </Link>
        </div>
      </div>
    </div>
  );
}
