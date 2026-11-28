'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search,
  MapPin,
  Building2,
  ClipboardList,
  DollarSign,
  Landmark,
  ArrowRight,
  X,
  Loader2,
  Clock,
  CornerDownLeft,
  UserCheck,
} from 'lucide-react';
import { PRIMARY_TABS, SECONDARY_TABS, isTabAllowed } from '@/lib/navigation';
import { clientApi } from '@/lib/client-api';
import { formatCompactBRL } from '@/lib/utils';

interface SearchItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
  icon: 'municipio' | 'stakeholder' | 'contact' | 'demanda' | 'emenda' | 'legislativo' | 'nav' | 'recent';
}

type Filter = 'todos' | 'municipio' | 'stakeholder' | 'contact' | 'demanda' | 'emenda' | 'legislativo';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'todos', label: 'Tudo' },
  { key: 'municipio', label: 'Municípios' },
  { key: 'stakeholder', label: 'Parceiros' },
  { key: 'contact', label: 'Presentes' },
  { key: 'demanda', label: 'Demandas' },
  { key: 'emenda', label: 'Emendas' },
  { key: 'legislativo', label: 'Legislativo' },
];

const RECENTS_KEY = 'recent-searches';

function normalize(v: string) {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Destaca o trecho digitado (ignorando acentos e maiúsculas). */
function Highlight({ text, query }: { text: string; query: string }) {
  const q = normalize(query.trim());
  if (q.length < 2) return <>{text}</>;
  const idx = normalize(text).indexOf(q);
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-brand-100 text-brand-800 rounded-sm px-0.5">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

interface GlobalSearchResponse {
  municipalities: any[];
  stakeholders: any[];
  contacts?: any[];
  demands: any[];
  emendas: any[];
  legislativo: any[];
}

interface Props {
  isAdmin?: boolean;
  allowedTabs?: string[] | null;
}

const ICONS = {
  municipio: MapPin,
  stakeholder: Building2,
  contact: UserCheck,
  demanda: ClipboardList,
  emenda: DollarSign,
  legislativo: Landmark,
  nav: ArrowRight,
  recent: Clock,
};

export function CommandPalette({ isAdmin = false, allowedTabs = null }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [remoteItems, setRemoteItems] = useState<SearchItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [filter, setFilter] = useState<Filter>('todos');
  const [recents, setRecents] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const navItems = useMemo<SearchItem[]>(() => {
    const tabs = [...PRIMARY_TABS, ...SECONDARY_TABS]
      .filter((t) => isAdmin || isTabAllowed(t.slug, allowedTabs))
      .map((t) => ({
        id: `nav-${t.slug}`,
        group: 'Navegação',
        title: t.label,
        subtitle: t.href,
        href: t.href,
        icon: 'nav' as const,
      }));
    if (isAdmin) {
      tabs.push({
        id: 'nav-admin',
        group: 'Navegação',
        title: 'Admin · Equipe & Saúde das Integrações',
        subtitle: '/admin',
        href: '/admin',
        icon: 'nav',
      });
    }
    return tabs;
  }, [isAdmin, allowedTabs]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    function onCustomOpen() {
      setOpen(true);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('open-command-palette', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('open-command-palette', onCustomOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setRemoteItems([]);
      setActiveIdx(0);
      setFilter('todos');
      try {
        setRecents(JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]').slice(0, 5));
      } catch {
        setRecents([]);
      }
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteItems([]);
      setLoading(false);
      setActiveIdx(0);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await clientApi<GlobalSearchResponse>(
          `/search?q=${encodeURIComponent(trimmed)}&limit=5`,
        );
        if (cancelled) return;

        const mapped: SearchItem[] = [];

        for (const m of res.municipalities ?? []) {
          mapped.push({
            id: `mun-${m.ibge_code}`,
            group: 'Municípios (Ceará)',
            title: `${m.name} · ${m.macro_region}`,
            subtitle: m.mayor_name
              ? `Prefeito(a): ${m.mayor_name}${m.mayor_party ? ` (${m.mayor_party})` : ''}`
              : `IBGE ${m.ibge_code}`,
            meta: m.votes_senado_2026
              ? `${Number(m.votes_senado_2026).toLocaleString('pt-BR')} votos 2026${m.rank_senado_2026 ? ` · ${m.rank_senado_2026}º` : ''}`
              : undefined,
            href: `/territorio?municipio=${m.ibge_code}`,
            icon: 'municipio',
          });
        }

        for (const s of res.stakeholders ?? []) {
          mapped.push({
            id: `stk-${s.id}`,
            group: 'Prefeituras, Instituições & Lideranças',
            title: s.name,
            subtitle: [s.leader_name, s.municipality_name].filter(Boolean).join(' · '),
            meta: `Pediu ${s.demands_count ?? 0}× · Pago ${formatCompactBRL(Number(s.emendas_pago_total ?? 0))}`,
            href: s.municipality_ibge
              ? `/territorio?municipio=${s.municipality_ibge}&stakeholder=${s.id}`
              : `/territorio?stakeholder=${s.id}`,
            icon: 'stakeholder',
          });
        }

        for (const c of res.contacts ?? []) {
          mapped.push({
            id: `cont-${c.id}`,
            group: 'Presentes no Gabinete (Indivíduos)',
            title: c.full_name,
            subtitle: [c.organization_name, c.role_title, c.municipality_name, c.phone].filter(Boolean).join(' · '),
            meta: `${c.visits_count ?? 1}× no gabinete`,
            href: `/presenca?tab=visitantes&q=${encodeURIComponent(c.full_name)}`,
            icon: 'contact',
          });
        }

        for (const d of res.demands ?? []) {
          mapped.push({
            id: `dem-${d.id}`,
            group: 'Demandas',
            title: d.title,
            subtitle: [d.requester_label, d.municipality_name, d.sector].filter(Boolean).join(' · '),
            meta: d.urgency?.toUpperCase(),
            href: `/demandas?id=${d.id}`,
            icon: 'demanda',
          });
        }

        for (const e of res.emendas ?? []) {
          mapped.push({
            id: `em-${e.id}`,
            group: 'Emendas',
            title: `${e.codigo_emenda ?? `Emenda ${e.ano}`} — ${e.municipio_display ?? 'Ceará'}`,
            subtitle: e.stakeholder_name ?? e.descricao ?? e.tipo_emenda,
            meta: formatCompactBRL(Number(e.valor_pago ?? e.valor_dotacao ?? 0)),
            href: `/emendas?search=${encodeURIComponent(e.codigo_emenda ?? e.municipio_display ?? '')}`,
            icon: 'emenda',
          });
        }

        for (const l of res.legislativo ?? []) {
          mapped.push({
            id: `leg-${l.casa}-${l.id}`,
            group: 'Legislativo (Senado & Câmara)',
            title: `${l.casa === 'SF' ? 'Senado' : 'Câmara'} · ${l.code}`,
            subtitle: l.summary,
            meta: l.status,
            href:
              l.casa === 'SF'
                ? `/legislativo?casa=senado&search=${encodeURIComponent(l.code)}`
                : `/legislativo/${l.id}`,
            icon: 'legislativo',
          });
        }

        setRemoteItems(mapped);
        setActiveIdx(0);
      } catch {
        if (!cancelled) setRemoteItems([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 140);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const combinedResults = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) {
      const recentItems: SearchItem[] = recents.map((r) => ({
        id: `recent-${r}`,
        group: 'Buscas recentes',
        title: r,
        href: `#recent:${r}`,
        icon: 'recent',
      }));
      return filter === 'todos' ? [...recentItems, ...navItems] : [];
    }
    const filteredNav = navItems.filter((n) => normalize(n.title).includes(q));
    const all = [...remoteItems, ...(filter === 'todos' ? filteredNav : [])];
    return filter === 'todos' ? all : all.filter((i) => i.icon === filter);
  }, [query, remoteItems, navItems, recents, filter]);

  function selectResult(href: string) {
    if (href.startsWith('#recent:')) {
      setQuery(href.slice('#recent:'.length));
      inputRef.current?.focus();
      return;
    }
    const term = query.trim();
    if (term.length >= 2) {
      try {
        const next = [term, ...recents.filter((r) => r !== term)].slice(0, 5);
        localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
      } catch {
        // sem armazenamento local: ignora
      }
    }
    setOpen(false);
    router.push(href);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, Math.max(combinedResults.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && combinedResults[activeIdx]) {
      e.preventDefault();
      selectResult(combinedResults[activeIdx].href);
    }
  }

  if (!open) return null;

  return (
    <div
      id="command-palette-modal"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] sm:pt-[13vh] px-4"
      onClick={() => setOpen(false)}
    >
      <div className="fixed inset-0 bg-slate-900/25 backdrop-blur-[2px]" />
      <div
        className="relative w-full max-w-2xl bg-white rounded-xl shadow-popover border border-[#E2E8F0] overflow-hidden animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E2E8F0]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            id="command-palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Buscar…"
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent outline-none"
          />
          {loading && <Loader2 className="w-4 h-4 text-brand-600 animate-spin shrink-0" />}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-[#E2E8F0] overflow-x-auto no-scrollbar">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => {
                setFilter(f.key);
                setActiveIdx(0);
                inputRef.current?.focus();
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap border transition-colors ${
                filter === f.key
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="max-h-[56vh] overflow-y-auto py-1.5">
          {combinedResults.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              {query.trim().length < 2 ? (
                'Digite ao menos 2 letras para buscar.'
              ) : loading ? (
                'Buscando…'
              ) : (
                <>
                  Nada encontrado para <span className="font-medium text-slate-800">&ldquo;{query}&rdquo;</span>
                  {filter !== 'todos' && ' neste filtro'}.
                </>
              )}
            </div>
          ) : (
            combinedResults.map((item, idx) => {
              const Icon = ICONS[item.icon];
              const prevGroup = idx > 0 ? combinedResults[idx - 1].group : null;
              const showGroupHeader = item.group !== prevGroup;
              const isSelected = idx === activeIdx;

              return (
                <div key={item.id}>
                  {showGroupHeader && (
                    <div className="px-4 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => selectResult(item.href)}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-2 text-left transition-colors ${
                      isSelected ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`p-1.5 rounded-md border shrink-0 ${
                          isSelected
                            ? 'bg-white border-slate-300 text-brand-600'
                            : 'bg-[#FAFAFA] border-slate-200/80 text-slate-500'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          <Highlight text={item.title} query={query} />
                        </p>
                        {item.subtitle && (
                          <p className="text-xs text-slate-500 truncate">
                            <Highlight text={item.subtitle} query={query} />
                          </p>
                        )}
                      </div>
                    </div>
                    {item.meta && (
                      <span className="shrink-0 text-[11px] font-medium tabular px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {item.meta}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 bg-[#FAFAFA] border-t border-[#E2E8F0] flex items-center gap-4 text-[11px] text-slate-500">
          <span>
            <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px]">↑↓</kbd>{' '}
            navegar
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px]">↵</kbd>{' '}
            abrir ficha
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px]">Esc</kbd>{' '}
            fechar
          </span>
          <span className="ml-auto inline-flex items-center gap-1 text-slate-400">
            <CornerDownLeft className="w-3 h-3" />
            {combinedResults.length} {combinedResults.length === 1 ? 'resultado' : 'resultados'}
          </span>
        </div>
      </div>
    </div>
  );
}
