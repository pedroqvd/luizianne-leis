export const ALL_TAB_SLUGS = [
  'painel',
  'territorio',
  'presenca',
  'demandas',
  'emendas',
  'legislativo',
  'editais',
  'cota',
  // Slugs legados preservados para compatibilidade retroativa com permissões existentes no banco:
  'articulacao',
  'despesas',
  'votes',
  'comissoes',
  'analytics',
  'atividade',
  'discursos',
  'frentes',
] as const;

export type TabSlug = (typeof ALL_TAB_SLUGS)[number];

export interface TabDefinition {
  slug: TabSlug;
  label: string;
  shortLabel: string;
  href: string;
  group: 'primary' | 'secondary';
}

/**
 * 6 Abas Principais no Centro da Topbar (Menos é Mais)
 */
export const PRIMARY_TABS: TabDefinition[] = [
  { slug: 'painel',      label: 'Painel',                     shortLabel: 'Painel',      href: '/',            group: 'primary' },
  { slug: 'territorio',  label: 'Território & Instituições',  shortLabel: 'Território',  href: '/territorio',  group: 'primary' },
  { slug: 'presenca',    label: 'Presença',                   shortLabel: 'Presença',    href: '/presenca',    group: 'primary' },
  { slug: 'demandas',    label: 'Demandas',                   shortLabel: 'Demandas',    href: '/demandas',    group: 'primary' },
  { slug: 'emendas',     label: 'Emendas',                    shortLabel: 'Emendas',     href: '/emendas',     group: 'primary' },
  { slug: 'legislativo', label: 'Legislativo',                shortLabel: 'Legislativo', href: '/legislativo', group: 'primary' },
];

/**
 * Barra Secundária Clara à Direita na Topbar (Admin exibido condicionalmente para administradores)
 */
export const SECONDARY_TABS: TabDefinition[] = [
  { slug: 'editais', label: 'Editais', shortLabel: 'Editais', href: '/editais', group: 'secondary' },
  { slug: 'cota',    label: 'Cota',    shortLabel: 'Cota',    href: '/cota',    group: 'secondary' },
];

export const ALL_TABS: TabDefinition[] = [...PRIMARY_TABS, ...SECONDARY_TABS];

export const LEGACY_SLUG_EQUIVALENTS: Partial<Record<TabSlug, TabSlug[]>> = {
  territorio: ['territorio', 'articulacao'],
  articulacao: ['territorio', 'articulacao'],
  cota: ['cota', 'despesas'],
  despesas: ['cota', 'despesas'],
  legislativo: ['legislativo', 'votes', 'comissoes', 'discursos', 'frentes', 'atividade'],
  painel: ['painel', 'analytics'],
};

export function isTabAllowed(slug: TabSlug, allowedTabs: string[] | null): boolean {
  if (allowedTabs === null) return true;
  const equivalents = LEGACY_SLUG_EQUIVALENTS[slug] ?? [slug];
  return equivalents.some((eq) => allowedTabs.includes(eq));
}
