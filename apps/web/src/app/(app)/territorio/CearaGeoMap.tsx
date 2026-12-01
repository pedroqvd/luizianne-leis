'use client';

import { useMemo, useState } from 'react';
import { CEARA_PATHS, CEARA_VIEWBOX } from './ceara-svg-paths';

export type MapMode = 'votos' | 'alinhamento' | 'emendas' | 'presencas' | 'radar';

export interface MapMunicipality {
  ibge_code: string;
  name: string;
  votes_senado_2026?: number | string | null;
  pct_senado_2026?: number | string | null;
  rank_senado_2026?: number | null;
  relationship_status?: string | null;
  prefeitura_emendas_pago?: number | string | null;
  institutions_emendas_pago?: number | string | null;
  total_meetings_count?: number | null;
  total_demands_count?: number | null;
}

const ALIGN_COLORS: Record<string, string> = {
  aliado_prioritario: '#7C3AED',
  base_elmano_luizianne: '#A78BFA',
  parceiro_estrategico: '#60A5FA',
  parceiro_institucional: '#94A3B8',
  em_articulacao: '#FBBF24',
  institucional: '#CBD5E1',
  oposicao: '#64748B',
};

const n = (v: unknown) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

/** Município em "atenção territorial": voto alto sem presença no gabinete ou sem nenhum pedido/emenda. */
export function computeAttention(munis: MapMunicipality[]): Set<string> {
  const votes = munis.map((m) => n(m.votes_senado_2026)).sort((a, b) => a - b);
  const q3 = votes.length ? votes[Math.floor(votes.length * 0.75)] : 0;
  const out = new Set<string>();
  for (const m of munis) {
    if (n(m.votes_senado_2026) < q3 || q3 === 0) continue;
    const noMeeting = n(m.total_meetings_count) === 0;
    const noDemand =
      n(m.total_demands_count) === 0 &&
      n(m.prefeitura_emendas_pago) + n(m.institutions_emendas_pago) === 0;
    if (noMeeting || noDemand) out.add(m.ibge_code);
  }
  return out;
}

function shade(t: number) {
  const a = 0.12 + Math.min(Math.max(t, 0), 1) * 0.88;
  return `rgba(124,58,237,${a.toFixed(2)})`;
}

export function CearaGeoMap({
  municipalities,
  mode,
  selectedIbge,
  onSelect,
  attention,
}: {
  municipalities: MapMunicipality[];
  mode: MapMode;
  selectedIbge: string | null;
  onSelect: (ibge: string) => void;
  attention: Set<string>;
}) {
  const [hover, setHover] = useState<MapMunicipality | null>(null);

  const metric = (m: MapMunicipality) => {
    if (mode === 'votos') return n(m.votes_senado_2026);
    if (mode === 'emendas') return n(m.prefeitura_emendas_pago) + n(m.institutions_emendas_pago);
    if (mode === 'presencas') return n(m.total_meetings_count);
    return 0;
  };

  const { max, byIbge } = useMemo(() => {
    const by = new Map<string, MapMunicipality>();
    let mx = 0;
    for (const m of municipalities) {
      by.set(m.ibge_code, m);
      mx = Math.max(mx, metric(m));
    }
    return { max: mx, byIbge: by };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [municipalities, mode]);

  function fillFor(ibge: string) {
    const m = byIbge.get(ibge);
    if (!m) return '#E2E8F0';
    if (mode === 'alinhamento') return ALIGN_COLORS[m.relationship_status ?? ''] ?? '#E2E8F0';
    if (mode === 'radar') return attention.has(ibge) ? '#DC2626' : 'rgba(148,163,184,0.28)';
    if (!max) return 'rgba(148,163,184,0.28)';
    const v = metric(m);
    if (v <= 0) return 'rgba(148,163,184,0.22)';
    return shade(Math.sqrt(v / max));
  }

  function label(m: MapMunicipality) {
    if (mode === 'votos')
      return `${n(m.votes_senado_2026).toLocaleString('pt-BR')} votos${m.pct_senado_2026 ? ` · ${m.pct_senado_2026}%` : ''}`;
    if (mode === 'emendas')
      return `R$ ${metric(m).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} pagos`;
    if (mode === 'presencas') return `${n(m.total_meetings_count)} presenças`;
    if (mode === 'radar')
      return attention.has(m.ibge_code)
        ? `Atenção · ${n(m.total_meetings_count)} pres. · ${n(m.total_demands_count)} ped.`
        : 'Sem alerta';
    return m.relationship_status?.replace(/_/g, ' ') ?? 'Sem classificação';
  }

  return (
    <div className="relative">
      <svg viewBox={CEARA_VIEWBOX} className="w-full h-auto max-h-[640px]" role="img" aria-label="Mapa dos 184 municípios do Ceará">
        {Object.entries(CEARA_PATHS).map(([ibge, d]) => (
          <path
            key={ibge}
            d={d}
            fill={fillFor(ibge)}
            stroke={selectedIbge === ibge ? '#0F172A' : 'rgba(255,255,255,0.9)'}
            strokeWidth={selectedIbge === ibge ? 1.6 : 0.5}
            className="cursor-pointer transition-opacity hover:opacity-70"
            onMouseEnter={() => setHover(byIbge.get(ibge) ?? null)}
            onMouseLeave={() => setHover(null)}
            onClick={() => onSelect(ibge)}
          />
        ))}
      </svg>
      {hover && (
        <div className="pointer-events-none absolute top-2 left-2 px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E8F0] shadow-popover text-xs">
          <p className="font-semibold text-slate-900">{hover.name}</p>
          <p className="text-slate-500 tabular">{label(hover)}</p>
        </div>
      )}
    </div>
  );
}
