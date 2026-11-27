import { Topbar } from '@/components/layout/Topbar';
import { CommandPalette } from '@/components/CommandPalette';
import { getUserAccessContext } from '@/lib/auth-guard';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { isAdmin, allowedTabs, email } = await getUserAccessContext();

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-slate-900">
      <Topbar isAdmin={isAdmin} allowedTabs={allowedTabs} userEmail={email} />
      <main className="flex-1">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </div>
      </main>
      <CommandPalette isAdmin={isAdmin} allowedTabs={allowedTabs} />
    </div>
  );
}
