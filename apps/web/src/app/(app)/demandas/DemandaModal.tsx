'use client';

import { useState, useTransition } from 'react';
import {
  createDemandaAndReturn,
  updateDemanda,
  type DemandaInput,
} from '@/app/(app)/actions/demandas';
import { X, Loader2 } from 'lucide-react';

export const PRIORITIES = [
  { value: 'urgente', label: 'Urgente', color: 'text-brand-700' },
  { value: 'alta', label: 'Alta', color: 'text-amber-700' },
  { value: 'normal', label: 'Normal', color: 'text-slate-600' },
  { value: 'baixa', label: 'Baixa', color: 'text-slate-400' },
];

export const IMPORTANCE_LEVELS = [
  { value: 'estrategica', label: 'Estratégica' },
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Média' },
  { value: 'rotina', label: 'Rotina' },
];

export const STATUSES = [
  { value: 'novo', label: 'Novo' },
  { value: 'em_analise', label: 'Em análise' },
  { value: 'em_andamento', label: 'Em andamento' },
  { value: 'aguardando', label: 'Retorno pendente' },
  { value: 'encaminhada', label: 'Encaminhada' },
  { value: 'atendida', label: 'Atendida' },
  { value: 'resolvido', label: 'Resolvido' },
  { value: 'arquivado', label: 'Arquivado' },
];

export const ADVISOR_NAMES = [
  'Marinete',
  'Afonso',
  'Karla Karam',
  'Nágela',
  'Pedro',
  'Wladia',
  'Senadora',
];

const SECTORS = [
  { value: 'saude', label: 'Saúde' },
  { value: 'educacao', label: 'Educação' },
  { value: 'cultura', label: 'Cultura' },
  { value: 'direitos_humanos', label: 'Direitos Humanos' },
  { value: 'mulheres_juventude', label: 'Mulheres & Juventude' },
  { value: 'agricultura_recursos_hidricos', label: 'Agricultura & Recursos Hídricos' },
  { value: 'infraestrutura', label: 'Infraestrutura' },
];

const DEMAND_TYPES = [
  { value: 'pedido_emenda', label: 'Pedido de Emenda' },
  { value: 'apoio_lei', label: 'Apoio a PL / PEC' },
  { value: 'oficio_indicacao', label: 'Ofício / Ministério' },
  { value: 'audiencia_agenda', label: 'Audiência / Agenda' },
  { value: 'edital_ministerio', label: 'Edital Federal' },
];

interface Member {
  id: string;
  name: string | null;
  email: string;
}

interface MunicipalityOption {
  id: number;
  ibge_code: string;
  name: string;
}

interface StakeholderOption {
  id: number;
  name: string;
  short_name?: string | null;
  type: string;
  municipality_ibge?: string | null;
}

interface Props {
  onClose: (created?: any) => void;
  members: Member[];
  municipalities?: MunicipalityOption[];
  stakeholders?: StakeholderOption[];
  initial?: (DemandaInput & { id: number }) | null;
}

export function DemandaModal({
  onClose,
  members,
  municipalities = [],
  stakeholders = [],
  initial,
}: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [demandType, setDemandType] = useState(initial?.demand_type ?? 'pedido_emenda');
  const [sector, setSector] = useState(initial?.sector ?? 'infraestrutura');
  const [stakeholderId, setStakeholderId] = useState<string>(
    initial?.stakeholder_id ? String(initial.stakeholder_id) : '',
  );
  const [municipalityIbge, setMunicipalityIbge] = useState(initial?.municipality_ibge ?? '');
  const [requesterName, setRequesterName] = useState(initial?.requester_name ?? '');
  const [requesterContact, setContact] = useState(initial?.requester_contact ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [status, setStatus] = useState(initial?.status ?? 'novo');
  const [priority, setPriority] = useState(initial?.urgency ?? initial?.priority ?? 'normal');
  const [importance, setImportance] = useState(initial?.importance ?? 'media');
  const [estimatedValue, setEstimatedValue] = useState<string>(
    initial?.estimated_value != null ? String(initial.estimated_value) : '',
  );
  const [targetMinistry, setTargetMinistry] = useState(initial?.target_ministry ?? '');
  const [protocolNumber, setProtocolNumber] = useState(initial?.protocol_number ?? '');
  const [assigneeLabel, setAssigneeLabel] = useState(initial?.assignee_label ?? '');
  const [assignedTo, setAssignedTo] = useState(initial?.assigned_to ?? '');
  const [dueDate, setDueDate] = useState(initial?.due_date ? initial.due_date.slice(0, 10) : '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [confidentialNotes, setConfidentialNotes] = useState(initial?.confidential_notes ?? '');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  function handleStakeholderChange(val: string) {
    setStakeholderId(val);
    if (val) {
      const stk = stakeholders.find((s) => String(s.id) === val);
      if (stk?.municipality_ibge && !municipalityIbge) {
        setMunicipalityIbge(stk.municipality_ibge);
      }
      if (stk && !requesterName) {
        setRequesterName(stk.short_name || stk.name);
      }
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('Título é obrigatório.');
      return;
    }

    const data: DemandaInput = {
      title: title.trim(),
      demand_type: demandType,
      sector,
      category: sector,
      stakeholder_id: stakeholderId ? Number(stakeholderId) : null,
      municipality_ibge: municipalityIbge || null,
      requester_name: requesterName || undefined,
      requester_contact: requesterContact || undefined,
      description: description || undefined,
      status,
      priority,
      urgency: priority,
      importance,
      estimated_value: estimatedValue !== '' ? Number(estimatedValue) : null,
      target_ministry: targetMinistry || null,
      protocol_number: protocolNumber || null,
      assignee_label: assigneeLabel || null,
      assigned_to: assignedTo || null,
      due_date: dueDate || null,
      notes: notes || undefined,
      confidential_notes: confidentialNotes || null,
    };

    startTransition(async () => {
      try {
        if (initial) {
          const updated = await updateDemanda(initial.id, data);
          onClose(updated);
        } else {
          const created = await createDemandaAndReturn(data);
          onClose(created);
        }
      } catch (err: any) {
        setError(err.message ?? 'Erro ao salvar.');
      }
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm"
      onClick={() => onClose()}
    >
      <div
        className="card-surface shadow-popover w-full max-w-2xl max-h-[92vh] flex flex-col animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2E8F0] shrink-0">
          <h2 className="text-sm font-semibold text-slate-900">
            {initial ? `Editar Demanda #${initial.id}` : 'Nova Demanda'}
          </h2>
          <button
            type="button"
            onClick={() => onClose()}
            className="p-1 text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 overflow-y-auto flex-1 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Pauta / Título *</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Custeio MAC Hospital Municipal ou Apoio ao PL..."
              className="input w-full text-xs"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tipo</label>
              <select
                value={demandType}
                onChange={(e) => setDemandType(e.target.value)}
                className="input w-full text-xs"
              >
                {DEMAND_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Setor</label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="input w-full text-xs"
              >
                {SECTORS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Município (CE)</label>
              <select
                value={municipalityIbge}
                onChange={(e) => setMunicipalityIbge(e.target.value)}
                className="input w-full text-xs"
              >
                <option value="">Nacional / Brasília / Geral</option>
                {municipalities.map((m) => (
                  <option key={m.ibge_code} value={m.ibge_code}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Prefeitura (Bloco A) ou Instituição (Bloco B)
              </label>
              <select
                value={stakeholderId}
                onChange={(e) => handleStakeholderChange(e.target.value)}
                className="input w-full text-xs"
              >
                <option value="">Sem vínculo institucional direto</option>
                {stakeholders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.type === 'prefeitura' ? '[Prefeitura] ' : '[Instituição] '}
                    {s.short_name || s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Solicitante</label>
                <input
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  placeholder="Nome"
                  className="input w-full text-xs"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">WhatsApp / Tel</label>
                <input
                  value={requesterContact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="(85) 9..."
                  className="input w-full text-xs"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="input w-full text-xs"
              >
                {STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Urgência</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="input w-full text-xs"
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Importância</label>
              <select
                value={importance}
                onChange={(e) => setImportance(e.target.value)}
                className="input w-full text-xs"
              >
                {IMPORTANCE_LEVELS.map((imp) => (
                  <option key={imp.value} value={imp.value}>
                    {imp.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Prazo</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="input w-full text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Valor Solicitado (R$)</label>
              <input
                type="number"
                min="0"
                step="1000"
                value={estimatedValue}
                onChange={(e) => setEstimatedValue(e.target.value)}
                placeholder="Ex: 500000"
                className="input w-full text-xs tabular"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Ministério / Órgão Destino
              </label>
              <input
                value={targetMinistry}
                onChange={(e) => setTargetMinistry(e.target.value)}
                placeholder="Ex: Ministério da Saúde / FNDE"
                className="input w-full text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nº Ofício / Protocolo</label>
              <input
                value={protocolNumber}
                onChange={(e) => setProtocolNumber(e.target.value)}
                placeholder="Ex: OF. 042/2026-GSLL"
                className="input w-full text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Assessor(a) Responsável
              </label>
              <input
                list="advisor-names-list"
                value={assigneeLabel}
                onChange={(e) => setAssigneeLabel(e.target.value)}
                placeholder="Ex: Marinete, Afonso, Karla Karam…"
                className="input w-full text-xs"
              />
              <datalist id="advisor-names-list">
                {ADVISOR_NAMES.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Conta Vinculada</label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="input w-full text-xs"
              >
                <option value="">Sem conta específica</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name ?? m.email}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Descrição da Pauta</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Resumo objetivo do pedido…"
              className="input w-full resize-none text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Último Encaminhamento</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Despacho atual…"
                className="input w-full resize-none text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Nota Reservada (Chefia)
              </label>
              <textarea
                value={confidentialNotes}
                onChange={(e) => setConfidentialNotes(e.target.value)}
                rows={2}
                placeholder="Observação política interna…"
                className="input w-full resize-none text-xs"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => onClose()}
              className="btn-secondary text-xs py-2 px-4"
            >
              Cancelar
            </button>
            <button type="submit" disabled={pending} className="btn-primary text-xs py-2 px-5">
              {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Salvar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
