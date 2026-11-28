'use client';

import { Search } from 'lucide-react';
import { openGlobalSearch } from '@/components/layout/Topbar';

export function PainelSearchBar() {
  return (
    <button
      type="button"
      id="painel-hero-search"
      onClick={openGlobalSearch}
      className="w-full flex items-center gap-3 px-4 py-2.5 bg-white hover:bg-slate-50/70 border border-[#E2E8F0] rounded-xl shadow-card text-left transition-all group"
    >
      <Search className="w-4 h-4 text-slate-400 group-hover:text-brand-600 transition-colors shrink-0" />
      <span className="text-sm text-slate-400 truncate">Buscar…</span>
    </button>
  );
}
