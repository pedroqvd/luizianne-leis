import { api } from '@/lib/api';
import { requireTabAccess } from '@/lib/auth-guard';
import { TerritorioOverviewClient } from './TerritorioOverviewClient';

export const dynamic = 'force-dynamic';

export default async function TerritorioPage({
  searchParams,
}: {
  searchParams?: { municipio?: string };
}) {
  const { isAdmin } = await requireTabAccess('territorio');

  let overview = {
    totals: {
      votes2026: 0,
      votes2022: 0,
      firstPlaceCities: 0,
      alliedMayors: 0,
      municipalitiesCount: 0,
      institutionsCount: 0,
    },
    municipalities: [] as any[],
    institutions: [] as any[],
  };

  try {
    overview = await api<typeof overview>('/territorio/overview');
  } catch {
    // Fallback vazio resiliente
  }

  return (
    <TerritorioOverviewClient
      data={overview}
      isAdmin={isAdmin}
      initialMunicipioIbge={searchParams?.municipio}
    />
  );
}
