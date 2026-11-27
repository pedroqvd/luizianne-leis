'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Search, LogOut } from 'lucide-react';
import { PRIMARY_TABS, SECONDARY_TABS, isTabAllowed } from '@/lib/navigation';
import { createClient } from '@/lib/supabase/client';

interface TopbarProps {
  isAdmin: boolean;
  allowedTabs: string[] | null;
  userEmail?: string | null;
}

export function openGlobalSearch() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('open-command-palette'));
  }
}

export function Topbar({ isAdmin, allowedTabs, userEmail }: TopbarProps) {
  const pathname = usePathname() ?? '/';

  const visiblePrimary = PRIMARY_TABS.filter(
    (t) => isAdmin || isTabAllowed(t.slug, allowedTabs),
  );
  const visibleSecondary = SECONDARY_TABS.filter(
    (t) => isAdmin || isTabAllowed(t.slug, allowedTabs),
  );

  function checkActive(href: string) {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  async function handleSignOut() {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // ignora erro de rede no signout
    }
    window.location.href = '/login';
  }

  return (
    <header
      id="app-topbar"
      className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8">
        {/* Linha principal da Topbar */}
        <div className="flex h-14 items-center justify-between gap-3">
          {/* Esquerda: Marca enxuta + Busca Global Instantânea (Ctrl+K) */}
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              id="topbar-brand-link"
              className="flex items-center gap-2.5 group shrink-0"
            >
              <Image
                src="/LOGO-LUIZIANNE-03.png"
                alt="Senadora Luizianne Lins"
                width={116}
                height={24}
                className="h-6 w-auto object-contain"
                priority
              />
              <div className="hidden sm:flex items-center gap-1.5 border-l border-slate-200 pl-2.5">
                <span className="text-[13px] font-semibold tracking-tight text-slate-900">
                  Senadora Luizianne Lins
                </span>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  CE · REDE
                </span>
              </div>
            </Link>

            <button
              type="button"
              id="global-search-trigger"
              onClick={openGlobalSearch}
              className="flex items-center gap-2 h-8 px-2.5 sm:px-3 rounded-lg bg-[#FAFAFA] hover:bg-slate-100/80 border border-[#E2E8F0] text-slate-500 hover:text-slate-800 text-xs transition-colors"
              title="Busca Global Instantânea (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="hidden xl:inline text-slate-400">
                Buscar município, prefeitura, demanda, emenda…
              </span>
              <span className="hidden md:inline xl:hidden text-slate-400">Buscar…</span>
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-medium text-slate-500 bg-white border border-slate-200 rounded">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Centro: 6 Abas Principais (Desktop) */}
          <nav
            aria-label="Navegação principal"
            className="hidden lg:flex items-center h-full gap-0.5"
          >
            {visiblePrimary.map((tab) => {
              const active = checkActive(tab.href);
              return (
                <Link
                  key={tab.slug}
                  href={tab.href}
                  id={`nav-tab-${tab.slug}`}
                  className={`relative flex items-center h-14 px-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'text-slate-950 font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-brand-600" />
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Direita: Barra Secundária Clara (Editais · Cota · Admin) + Sair */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div
              aria-label="Barra secundária"
              className="hidden md:flex items-center gap-0.5 pr-1.5 border-r border-slate-200"
            >
              {visibleSecondary.map((tab) => {
                const active = checkActive(tab.href);
                return (
                  <Link
                    key={tab.slug}
                    href={tab.href}
                    id={`nav-sec-${tab.slug}`}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? 'bg-slate-100 text-slate-950 font-semibold'
                        : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {tab.label}
                  </Link>
                );
              })}
              {isAdmin && (
                <Link
                  href="/admin"
                  id="nav-sec-admin"
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    checkActive('/admin')
                      ? 'bg-slate-100 text-slate-950 font-semibold'
                      : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  Admin
                </Link>
              )}
            </div>

            <button
              type="button"
              id="topbar-signout-btn"
              onClick={handleSignOut}
              title={userEmail ? `Sair (${userEmail})` : 'Encerrar sessão'}
              className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Sair</span>
            </button>
          </div>
        </div>

        {/* Linha responsiva Mobile/Tablet (< lg): todas as abas visíveis sem esconder nada */}
        <nav
          aria-label="Navegação móvel"
          className="flex lg:hidden items-center gap-1 overflow-x-auto no-scrollbar border-t border-slate-100 py-1.5 -mx-4 px-4"
        >
          {visiblePrimary.map((tab) => {
            const active = checkActive(tab.href);
            return (
              <Link
                key={tab.slug}
                href={tab.href}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.shortLabel}
              </Link>
            );
          })}
          <span className="h-3.5 w-px bg-slate-200 mx-0.5 shrink-0" />
          {visibleSecondary.map((tab) => {
            const active = checkActive(tab.href);
            return (
              <Link
                key={tab.slug}
                href={tab.href}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-slate-200/70 text-slate-900 font-semibold'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.shortLabel}
              </Link>
            );
          })}
          {isAdmin && (
            <Link
              href="/admin"
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                checkActive('/admin')
                  ? 'bg-slate-200/70 text-slate-900 font-semibold'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Admin
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
