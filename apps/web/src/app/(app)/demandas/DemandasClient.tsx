'use client';

import { useState, useTransition, useDeferredValue } from 'react';
import Link from 'next/link';
import {
  deleteDemanda,
  updateDemanda,
  type DemandaInput,
} from '@/app/(app)/actions/demandas';
import { DemandaModal, STATUSES } from './DemandaModal';
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  ClipboardList,
  AlertCircle,
  Calendar,
  Search,
  X,
  Repeat,
  Landmark,
  DollarSign,
  Phone,
} from 'lucide-react';

interface Member {
  id: string;
  name: string | null;
  email: string;
}

interface Demand {
  id: number;
  title: string;
  requester_name: string | null;
  requester_contact: string | null;
  description: string | null;
  category: string;
  sector?: string;
  demand_type?: string;
  status: string;
  priority: string;
  urgency?: string;
  importance?: string;
  protocol_number?: string | null;
  presence_id?: number | null;
  presence_date?: string | null;
  presence_advisors?: string[];
  municipality_name?: string | null;
  municipality_ibge?: string | null;
  stakeholder_name?: string | null;
  stakeholder_type?: string | null;
  stakeholder_meetings?: number;
  stakeholder_demands?: number;
  assigned_to: string | null;
  due_date: string | null;
  notes: string | null;
  created_at: string;
  assignee?: { name: string | null } | null;
}

interface Props {
  demands: Demand[];
  members: Member[];
  initialSector?: string;
  initialType?: string;
  highlightId?: number;
}

const DEMAND_TYPE_LABELS: Record<string, { label: string; color: string }> = {
  pedido_emenda: {
    label: 'Pedido de Emenda',
    color: 'bg-brand-50 text-brand-700 border-brand-200',
  },
  apoio_lei: {
    label: 'Apoio a PL / PEC',
    color: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  audiencia_agenda: {
    label: 'Audiência / Agenda',
    color: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  oficio_indicacao: {
    label: 'Ofício / Ministério',
    color: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  edital_ministerio: {
    label: 'Edital Federal',
    color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

const SECTOR_LABELS: Record<string, string> = {
  saude: 'Saúde',
  educacao: 'Educação',
  cultura: 'Cultura',
  direitos_humanos: 'Direitos Humanos',
  mulheres_juventude: 'Mulheres & Juventude',
  agricultura_recursos_hidricos: 'Agricultura & Hídricos',
  infraestrutura: 'Infraestrutura',
};

function fmtDateBR(iso?: string | null) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function DemandasClient({
  demands: initial,
  members,
  initialSector,
  initialType,
  highlightId,
}: Props) {
  const [demands, setDemands] = useState(initial);
  const [statusFilter, setStatusFilter] = useState('todas');
  const [typeFilter, setTypeFilter] = useState(initialType ?? 'todos');
  const [sectorFilter, setSectorFilter] = useState(initialSector ?? 'todos');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<(DemandaInput & { id: number }) | null>(null);
  const [drawerDemand, setDrawerDemand] = useState<Demand | null>(
    highlightId ? (initial.find((x) => x.id === highlightId) ?? null) : null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const normalizedSearch = deferredSearch.trim().toLowerCase();
  const filtered = demands.filter((d) => {
    if (statusFilter !== 'todas' && d.status !== statusFilter) return false;
    if (typeFilter !== 'todos' && d.demand_type !== typeFilter) return false;
    if (sectorFilter !== 'todos' && d.sector !== sectorFilter) return false;
    if (!normalizedSearch) return true;
    const hay = [
      d.title,
      d.requester_name,
      d.stakeholder_name,
      d.municipality_name,
      d.protocol_number,
      d.description,
      d.notes,
      ...(d.presence_advisors ?? []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(normalizedSearch);
  });

  function openEdit(d: Demand) {
    setErrorMsg(null);
    setEditing({
      id: d.id,
      title: d.title,
      requester_name: d.requester_name ?? undefined,
      requester_contact: d.requester_contact ?? undefined,
      description: d.description ?? undefined,
      category: d.category,
      sector: d.sector,
      demand_type: d.demand_type,
      status: d.status,
      priority: d.urgency ?? d.priority,
      assigned_to: d.assigned_to,
      due_date: d.due_date,
      notes: d.notes ?? undefined,
    });
    setShowModal(true);
  }

  function handleInlinePatch(id: number, patch: Partial<DemandaInput>) {
    setErrorMsg(null);
    setDemands((ds) => ds.map((d) => (d.id === id ? { ...d, ...patch } : d)));
    startTransition(async () => {
      try {
        await updateDemanda(id, patch);
      } catch (e: any) {
        setErrorMsg(e?.message ?? 'Erro ao salvar alteração.');
      }
    });
  }

  function handleDelete(id: number) {
    if (!confirm('Excluir esta demanda?')) return;
    setErrorMsg(null);
    startTransition(async () => {
      try {
        await deleteDemanda(id);
        setDemands((ds) => ds.filter((d) => d.id !== id));
        if (drawerDemand?.id === id) setDrawerDemand(null);
      } catch (e: any) {
        setErrorMsg(e?.message ?? 'Erro ao excluir demanda.');
      }
    });
  }

  const emendaCount = demands.filter((d) => d.demand_type === 'pedido_emenda').length;
  const leiCount = demands.filter((d) => d.demand_type === 'apoio_lei').length;
  const openCount = demands.filter(
    (d) => !['resolvido', 'atendida', 'arquivado', 'arquivada'].includes(d.status),
  ).length;

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="page-title">Planilha Executiva de Demandas</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Pedidos reais originados nos atendimentos presenciais do gabinete — edite status e urgência direto na linha.
          </p>
        </div>
        <button
          onClick={() => {
            setEditing(null);
            setShowModal(true);
          }}
          className="btn-primary text-xs py-2 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" /> + Nova Demanda
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-xl px-4 py-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* KPIs Reais */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="stat-card">
          <p className="section-label">Total de Demandas</p>
          <p className="text-2xl font-bold text-slate-900 tabular mt-1">{demands.length}</p>
          <p className="text-xs text-slate-500 mt-0.5">{openCount} em aberto / tramitação</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Pedidos de Emenda</p>
          <p className="text-2xl font-bold text-brand-600 tabular mt-1">{emendaCount}</p>
          <p className="text-xs text-slate-500 mt-0.5">prefeituras, hospitais, IFCE/UFC e OSCs</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Apoio a PL / PEC</p>
          <p className="text-2xl font-bold text-purple-700 tabular mt-1">{leiCount}</p>
          <p className="text-xs text-slate-500 mt-0.5">articulação legislativa e relatorias</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Agendas & Ofícios</p>
          <p className="text-2xl font-bold text-blue-700 tabular mt-1">
            {demands.length - emendaCount - leiCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">ministérios, audiências e convites</p>
        </div>
      </div>

      {/* Barra de Filtros + Busca */}
      <div className="card-surface p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[
            { key: 'todos', label: 'Todos os Tipos' },
            { key: 'pedido_emenda', label: 'Emendas', icon: DollarSign },
            { key: 'apoio_lei', label: 'PL / PEC', icon: Landmark },
            { key: 'audiencia_agenda', label: 'Agendas', icon: Calendar },
            { key: 'oficio_indicacao', label: 'Ofícios' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTypeFilter(t.key)}
              className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                typeFilter === t.key
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-white text-slate-600 border-[#E2E8F0] hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="todas">Todos os Status</option>
            <option value="novo">Novos</option>
            <option value="em_andamento">Em andamento</option>
            <option value="aguardando">Aguardando</option>
            <option value="resolvido">Resolvidos</option>
            <option value="arquivado">Arquivados</option>
          </select>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="todos">Todos os Setores</option>
            {Object.entries(SECTOR_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="relative min-w-[240px] sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar demanda, cidade, PL, solicitante…"
            className="input text-xs pl-8 pr-7 py-1.5"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Planilha Executiva Densa */}
      {filtered.length === 0 ? (
        <div className="card-surface py-16 text-center text-slate-400 text-sm">
          <ClipboardList className="w-8 h-8 mx-auto mb-3 opacity-30" />
          Nenhuma demanda encontrada para este filtro.
        </div>
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense text-xs">
              <thead>
                <tr>
                  <th>Demanda / Pauta</th>
                  <th>Solicitante & Recorrência</th>
                  <th>Município / Setor</th>
                  <th>Tipo</th>
                  <th>Urgência</th>
                  <th>Status</th>
                  <th>Origem / Encaminhamento</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const dtype =
                    DEMAND_TYPE_LABELS[d.demand_type ?? ''] ?? DEMAND_TYPE_LABELS.pedido_emenda;
                  const urgVal = d.urgency ?? d.priority ?? 'normal';
                  return (
                    <tr
                      key={d.id}
                      onClick={() => setDrawerDemand(d)}
                      className="cursor-pointer"
                    >
                      <td className="max-w-[300px]">
                        <div className="flex items-start gap-1.5">
                          <span className="font-semibold text-slate-900 line-clamp-2">
                            {d.title}
                          </span>
                        </div>
                        {d.protocol_number && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-bold">
                            {d.protocol_number}
                          </span>
                        )}
                      </td>

                      <td className="max-w-[220px]">
                        <p className="font-medium text-slate-800 truncate">
                          {d.stakeholder_name ?? d.requester_name ?? '—'}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                          {(d.stakeholder_meetings ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-amber-700 font-semibold tabular">
                              <Repeat className="w-2.5 h-2.5" /> {d.stakeholder_meetings}× pres. ·{' '}
                              {d.stakeholder_demands} ped.
                            </span>
                          )}
                          {!d.stakeholder_meetings && d.requester_contact && (
                            <span className="truncate tabular">{d.requester_contact}</span>
                          )}
                        </div>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        {d.municipality_name ? (
                          <Link
                            href={`/territorio?municipio=${d.municipality_ibge ?? ''}`}
                            className="font-semibold text-brand-700 hover:underline block"
                          >
                            {d.municipality_name}
                          </Link>
                        ) : (
                          <span className="text-slate-400">Nacional / DF</span>
                        )}
                        <span className="text-[11px] text-slate-500">
                          {SECTOR_LABELS[d.sector ?? ''] ?? d.category}
                        </span>
                      </td>

                      <td>
                        <span className={`badge border text-[10px] ${dtype.color}`}>
                          {dtype.label}
                        </span>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <select
                          value={urgVal}
                          onChange={(e) =>
                            handleInlinePatch(d.id, {
                              priority: e.target.value,
                              urgency: e.target.value,
                            })
                          }
                          className={`text-[11px] font-semibold rounded-md px-2 py-1 border bg-white cursor-pointer ${
                            urgVal === 'urgente'
                              ? 'text-brand-700 border-brand-200 bg-brand-50'
                              : urgVal === 'alta'
                                ? 'text-amber-700 border-amber-200 bg-amber-50'
                                : 'text-slate-600 border-[#E2E8F0]'
                          }`}
                        >
                          <option value="urgente">Urgente</option>
                          <option value="alta">Alta</option>
                          <option value="normal">Normal</option>
                          <option value="baixa">Baixa</option>
                        </select>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <select
                          value={d.status}
                          onChange={(e) => handleInlinePatch(d.id, { status: e.target.value })}
                          className={`text-[11px] font-semibold rounded-md px-2 py-1 border bg-white cursor-pointer ${
                            d.status === 'resolvido' || d.status === 'atendida'
                              ? 'text-emerald-700 border-emerald-200 bg-emerald-50'
                              : d.status === 'em_andamento'
                                ? 'text-blue-700 border-blue-200 bg-blue-50'
                                : 'text-slate-700 border-[#E2E8F0]'
                          }`}
                        >
                          {STATUSES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="max-w-[210px]" onClick={(e) => e.stopPropagation()}>
                        {d.presence_date && (
                          <Link
                            href={`/presenca?q=${encodeURIComponent(d.requester_name?.split('(')[0]?.trim() ?? d.title.slice(0, 20))}`}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-brand-700"
                          >
                            <Calendar className="w-3 h-3 text-slate-400" />
                            Presença {fmtDateBR(d.presence_date)}
                          </Link>
                        )}
                        {d.notes && (
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">{d.notes}</p>
                        )}
                      </td>

                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openEdit(d)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
                            title="Editar detalhes"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(d.id)}
                            disabled={pending}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"
                            title="Excluir"
                          >
                            {pending ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Slide-over Drawer de Detalhes da Demanda */}
      {drawerDemand && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
          onClick={() => setDrawerDemand(null)}
        >
          <div
            className="w-full max-w-lg bg-white h-full border-l border-[#E2E8F0] shadow-popover flex flex-col overflow-y-auto p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
              <div>
                <span className="section-label">Ficha da Demanda #{drawerDemand.id}</span>
                <h2 className="text-base font-bold text-slate-900 mt-1 leading-snug">
                  {drawerDemand.title}
                </h2>
              </div>
              <button
                onClick={() => setDrawerDemand(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0]">
                <span className="text-slate-400 block text-[11px]">Solicitante</span>
                <strong className="text-slate-900 block mt-0.5">
                  {drawerDemand.requester_name ?? drawerDemand.stakeholder_name ?? '—'}
                </strong>
                {drawerDemand.requester_contact && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 mt-1 tabular">
                    <Phone className="w-3 h-3" /> {drawerDemand.requester_contact}
                  </span>
                )}
              </div>
              <div className="p-3 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0]">
                <span className="text-slate-400 block text-[11px]">Município & Setor</span>
                <strong className="text-slate-900 block mt-0.5">
                  {drawerDemand.municipality_name ?? 'Nacional / Brasília'}
                </strong>
                <span className="text-slate-500 block mt-0.5">
                  {SECTOR_LABELS[drawerDemand.sector ?? ''] ?? drawerDemand.category}
                </span>
              </div>
            </div>

            {drawerDemand.description && (
              <div className="text-xs space-y-1">
                <span className="section-label block">Pauta Original</span>
                <p className="text-slate-700 leading-relaxed bg-[#FAFAFA] p-3 rounded-lg border border-[#E2E8F0]">
                  {drawerDemand.description}
                </p>
              </div>
            )}

            <div className="text-xs space-y-1">
              <span className="section-label block">Encaminhamento / Notas do Gabinete</span>
              <p className="text-slate-700 leading-relaxed bg-[#FAFAFA] p-3 rounded-lg border border-[#E2E8F0]">
                {drawerDemand.notes || 'Sem encaminhamento detalhado registrado.'}
              </p>
            </div>

            {drawerDemand.presence_date && (
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs flex items-center justify-between">
                <div>
                  <strong className="text-blue-900 block">Originada em Atendimento Presencial</strong>
                  <span className="text-blue-700">
                    Data: {fmtDateBR(drawerDemand.presence_date)}
                    {(drawerDemand.presence_advisors?.length ?? 0) > 0
                      ? ` · Atendido por ${drawerDemand.presence_advisors?.join(', ')}`
                      : ''}
                  </span>
                </div>
                <Link
                  href={`/presenca?q=${encodeURIComponent(drawerDemand.requester_name?.split('(')[0]?.trim() ?? '')}`}
                  className="btn-secondary text-xs py-1.5 px-2.5"
                >
                  Ver Folha
                </Link>
              </div>
            )}

            <div className="pt-2 flex gap-2">
              <button
                onClick={() => {
                  const d = drawerDemand;
                  setDrawerDemand(null);
                  openEdit(d);
                }}
                className="btn-primary flex-1 justify-center text-xs"
              >
                <Pencil className="w-3.5 h-3.5" /> Editar Demanda
              </button>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <DemandaModal
          members={members}
          initial={editing}
          onClose={(saved?: any) => {
            if (saved) {
              setDemands((ds) => {
                const exists = ds.some((d) => d.id === saved.id);
                return exists
                  ? ds.map((d) => (d.id === saved.id ? { ...d, ...saved } : d))
                  : [saved, ...ds];
              });
            }
            setShowModal(false);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
