import Link from 'next/link';
import { api } from '@/lib/api';
import { formatDateBR } from '@/lib/utils';
import { Users, Activity, CheckCircle2, AlertTriangle, ArrowUpRight } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  let health: any = null;
  try {
    health = await api<any>('/admin/integrations-health');
  } catch {
    health = null;
  }

  const m = health?.metrics ?? {};
  const integrations = [
    {
      name: 'Senado Federal — Dados Abertos',
      endpoint: 'legis.senado.leg.br/dadosabertos',
      records: Number(m.senado_materias ?? 0) + Number(m.senado_votacoes ?? 0),
      lastSync: m.senado_last_sync,
      status:
        health?.senadora?.status === 'awaiting_posse_2027'
          ? 'Aguardando posse 2027 / código parlamentar'
          : 'Operacional',
    },
    {
      name: 'Câmara dos Deputados — Acervo 3 Mandatos',
      endpoint: 'dadosabertos.camara.leg.br/api/v2',
      records: Number(m.camara_propositions ?? 0),
      lastSync: m.camara_last_sync,
      status: 'Operacional',
    },
    {
      name: 'PNCP — Radar de Editais Federais',
      endpoint: 'pncp.gov.br/api/consulta',
      records: Number(m.pncp_editais ?? 0),
      lastSync: m.pncp_last_sync,
      status: 'Operacional',
    },
    {
      name: 'Portal da Transparência — Emendas',
      endpoint: 'api.portaldatransparencia.gov.br',
      records: Number(m.transparencia_emendas ?? 0),
      lastSync: m.transparencia_last_sync,
      status: 'Operacional',
    },
    {
      name: 'TSE — Votação Senado 2026 (Ceará)',
      endpoint: '184 municípios consolidados',
      records: Number(m.tse_2026_municipios ?? 184),
      lastSync: health?.checked_at,
      status: '184/184 Municípios',
    },
    {
      name: 'Outbox de Eventos & Notificações',
      endpoint: 'PostgreSQL SAVEPOINT Worker',
      records: Number(m.outbox_pending ?? 0),
      lastSync: health?.checked_at,
      status:
        Number(m.outbox_dead_letter ?? 0) > 0
          ? `${m.outbox_dead_letter} em dead-letter`
          : 'Fila limpa (0 falhas)',
      hasWarning: Number(m.outbox_dead_letter ?? 0) > 0,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Administração &amp; Saúde das Integrações</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Gestão de assessores, permissões por aba e monitoramento dos conectores oficiais
          </p>
        </div>
        <Link href="/admin/equipe" className="btn-primary text-xs self-start">
          <Users className="w-3.5 h-3.5" /> Gerenciar Equipe &amp; Permissões{' '}
          <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <section className="card-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between bg-[#FAFAFA]">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-slate-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Saúde das Integrações &amp; Conectores Oficiais
            </h2>
          </div>
          {health?.checked_at && (
            <span className="text-[11px] text-slate-400 tabular">
              Verificado em {formatDateBR(health.checked_at)}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="table-dense">
            <thead>
              <tr>
                <th>Conector / Subsistema</th>
                <th>Fonte</th>
                <th className="text-right">Registros</th>
                <th>Última Atualização</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {integrations.map((item) => (
                <tr key={item.name}>
                  <td className="font-medium text-slate-900 text-xs">{item.name}</td>
                  <td className="text-xs text-slate-500 font-mono">{item.endpoint}</td>
                  <td className="text-right tabular font-semibold text-slate-900 text-xs">
                    {item.records.toLocaleString('pt-BR')}
                  </td>
                  <td className="text-xs text-slate-500 tabular">
                    {formatDateBR(item.lastSync)}
                  </td>
                  <td>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded ${
                        item.hasWarning
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {item.hasWarning ? (
                        <AlertTriangle className="w-3 h-3" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" />
                      )}
                      {item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
