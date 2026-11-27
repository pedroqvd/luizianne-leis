'use client';

import { Search } from 'lucide-react';
import { openGlobalSearch } from '@/components/layout/Topbar';

export function PainelSearchBar() {
  return (
    <button
      type="button"
      id="painel-hero-search"
      onClick={openGlobalSearch}
      className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-white hover:bg-slate-50/70 border border-[#E2E8F0] rounded-xl shadow-card text-left transition-all group"
    >
      <div className="flex items-center gap-3 min-w-0">
        <Search className="w-4 h-4 text-slate-400 group-hover:text-brand-600 transition-colors shrink-0" />
        <span className="text-sm text-slate-500 truncate">
          Buscar qualquer Município, Prefeitura, Instituição, Prefeito, Demanda, Emenda ou Matéria…
        </span>
      </div>
      <div className="hidden sm:flex items-center gap-1 shrink-0">
        <kbd className="px-2 py-0.5 text-[11px] font-mono font-medium text-slate-500 bg-[#FAFAFA] border border-slate-200 rounded">
          Ctrl + K
        </kbd>
      </div>
    </button>
  );
}
