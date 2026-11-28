'use client';

import { useState, useTransition } from 'react';
import {
  createPresenceRecord,
  uploadPresencePhoto,
  type AttendeeInput,
} from '@/app/(app)/actions/presenca';
import {
  X,
  MapPin,
  Calendar,
  Loader2,
  Plus,
  Trash2,
  UserCheck,
  Sparkles,
  Repeat,
} from 'lucide-react';

export interface DirectoryContact {
  id: number;
  full_name: string;
  organization_name: string | null;
  role_title: string | null;
  phone: string | null;
  email: string | null;
  social_handle: string | null;
  locality_raw: string | null;
  municipality_ibge: string | null;
  municipality_name?: string | null;
  visits_count: number;
  last_visit_at: string | null;
}

interface MunicipalityOpt {
  id: number;
  ibge_code: string;
  name: string;
}

interface Props {
  contacts: DirectoryContact[];
  municipalities: MunicipalityOpt[];
  onClose: (record?: any) => void;
}

const ADVISOR_CHIPS = [
  'Senadora Luizianne',
  'Marinete',
  'Afonso',
  'Karla Karam',
  'Nágela',
  'Pedro',
  'Wladia',
] as const;

const SECTORS = [
  { value: 'infraestrutura', label: 'Infraestrutura / Cidades' },
  { value: 'saude', label: 'Saúde' },
  { value: 'educacao', label: 'Educação' },
  { value: 'cultura', label: 'Cultura' },
  { value: 'direitos_humanos', label: 'Direitos Humanos & Trabalho' },
  { value: 'mulheres_juventude', label: 'Mulheres & Juventude' },
  { value: 'agricultura_recursos_hidricos', label: 'Agricultura & Recursos Hídricos' },
] as const;

const DEMAND_TYPES = [
  { value: 'pedido_emenda', label: 'Pedido de Emenda / Recurso' },
  { value: 'apoio_lei', label: 'Apoio a PL / PEC / Legislativo' },
  { value: 'audiencia_agenda', label: 'Audiência / Agenda / Convite' },
  { value: 'oficio_indicacao', label: 'Ofício / Articulação em Ministério' },
] as const;

interface AttendeeRow extends AttendeeInput {
  _uid: string;
  matchedVisits?: number;
}

function emptyAttendee(): AttendeeRow {
  return {
    _uid: Math.random().toString(36).slice(2, 9),
    attendee_name: '',
    organization_name: '',
    role_title: '',
    phone: '',
    locality_raw: '',
    social_handle: '',
  };
}

export function PresenceForm({ contacts, municipalities, onClose }: Props) {
  const [location, setLocation] = useState<'brasilia' | 'fortaleza' | 'interior'>('brasilia');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [attendedBy, setAttendedBy] = useState<string[]>(['Marinete']);
  const [sector, setSector] = useState('infraestrutura');
  const [municipalityIbge, setMunicipalityIbge] = useState('');
  const [pauta, setPauta] = useState('');
  const [encaminhamento, setEncaminhamento] = useState('');
  const [attendees, setAttendees] = useState<AttendeeRow[]>([emptyAttendee()]);
  const [activeSuggestRow, setActiveSuggestRow] = useState<string | null>(null);

  const [createDemand, setCreateDemand] = useState(true);
  const [demandType, setDemandType] = useState('pedido_emenda');
  const [urgency, setUrgency] = useState('normal');
  const [protocolNumber, setProtocolNumber] = useState('');

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  function toggleAdvisor(name: string) {
    setAttendedBy((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    );
  }

  function updateRow(uid: string, patch: Partial<AttendeeRow>) {
    setAttendees((rows) => rows.map((r) => (r._uid === uid ? { ...r, ...patch } : r)));
  }

  function applySuggestedContact(uid: string, c: DirectoryContact) {
    updateRow(uid, {
      attendee_name: c.full_name,
      organization_name: c.organization_name ?? '',
      role_title: c.role_title ?? '',
      phone: c.phone ?? '',
      locality_raw: c.municipality_name ?? c.locality_raw ?? '',
      municipality_ibge: c.municipality_ibge ?? undefined,
      social_handle: c.social_handle ?? c.email ?? '',
      matchedVisits: c.visits_count,
    });
    if (c.municipality_ibge && !municipalityIbge) {
      setMunicipalityIbge(c.municipality_ibge);
    }
    setActiveSuggestRow(null);
  }

  function getSuggestions(queryName: string, queryPhone: string): DirectoryContact[] {
    const qn = queryName.trim().toLowerCase();
    const qp = queryPhone.replace(/\D/g, '');
    if (qn.length < 2 && qp.length < 4) return [];
    return contacts
      .filter((c) => {
        const matchN = qn.length >= 2 && c.full_name.toLowerCase().includes(qn);
        const matchP = qp.length >= 4 && (c.phone ?? '').replace(/\D/g, '').includes(qp);
        return matchN || matchP;
      })
      .slice(0, 5);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validAttendees = attendees.filter((a) => a.attendee_name.trim());
    if (validAttendees.length === 0) {
      setError('Informe ao menos 1 presente na folha.');
      return;
    }
    setError('');

    startTransition(async () => {
      try {
        let photo_url: string | undefined;
        if (photoFile) {
          const fd = new FormData();
          fd.append('photo', photoFile);
          photo_url = await uploadPresencePhoto(fd);
        }

        const record = await createPresenceRecord({
          location,
          date,
          type: 'reuniao',
          pauta: pauta || undefined,
          encaminhamento: encaminhamento || undefined,
          attended_by: attendedBy,
          sector,
          municipality_ibge: municipalityIbge || undefined,
          photo_url,
          attendees: validAttendees.map((a) => {
            const sh = a.social_handle?.trim() ?? '';
            const isEmail = sh.includes('@') && sh.split('@')[1]?.includes('.');
            return {
              attendee_name: a.attendee_name,
              organization_name: a.organization_name,
              role_title: a.role_title,
              phone: a.phone,
              email: isEmail ? sh : undefined,
              social_handle: !isEmail ? sh : undefined,
              locality_raw: a.locality_raw,
              municipality_ibge: a.municipality_ibge,
            };
          }),
          create_demand: {
            enabled: createDemand && Boolean(pauta.trim() || encaminhamento.trim()),
            demand_type: demandType,
            urgency,
            protocol_number: protocolNumber || undefined,
          },
        });
        onClose(record);
      } catch (err: any) {
        setError(err.message ?? 'Erro ao salvar folha de presença.');
      }
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-[2px]">
      <div className="card-surface shadow-popover w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-fade-in-up">
        {/* Cabeçalho */}
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between bg-[#FAFAFA]">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Lançar Folha de Presença — Atendimento Presencial
            </h2>
            <p className="text-xs text-slate-500">
              Cabeçalho da reunião + lista dos indivíduos presentes (autocompleta visitantes recorrentes)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onClose()}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-5 flex-1 text-xs">
          {/* BLOCO 1: Cabeçalho da Reunião (igual ao topo da Folha Física) */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                <Calendar className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                Data *
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="input text-xs py-2"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                <MapPin className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                Local do Atendimento
              </label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value as any)}
                className="input text-xs py-2"
              >
                <option value="brasilia">Gabinete Brasília</option>
                <option value="fortaleza">Escritório Fortaleza</option>
                <option value="interior">Interior / Viagem CE</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Município Principal (CE)
              </label>
              <select
                value={municipalityIbge}
                onChange={(e) => setMunicipalityIbge(e.target.value)}
                className="input text-xs py-2"
              >
                <option value="">Outro estado / Nacional / Geral</option>
                {municipalities.map((m) => (
                  <option key={m.ibge_code} value={m.ibge_code}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Setor Principal</label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="input text-xs py-2"
              >
                {SECTORS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quem atendeu no gabinete */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">
              Atendido por (selecione quem participou pelo gabinete)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ADVISOR_CHIPS.map((adv) => {
                const active = attendedBy.includes(adv);
                return (
                  <button
                    key={adv}
                    type="button"
                    onClick={() => toggleAdvisor(adv)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-brand-600 text-white border-brand-600'
                        : 'bg-white text-slate-600 border-[#E2E8F0] hover:bg-slate-50'
                    }`}
                  >
                    {adv}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pauta e Encaminhamento */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Pauta da Reunião (como na folha)
              </label>
              <textarea
                rows={2}
                value={pauta}
                onChange={(e) => setPauta(e.target.value)}
                placeholder="Ex: Solicitação de Emenda Parlamentar para custeio da saúde / Apoio ao PL 185/2024…"
                className="input text-xs resize-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Encaminhamentos / Despacho
              </label>
              <textarea
                rows={2}
                value={encaminhamento}
                onChange={(e) => setEncaminhamento(e.target.value)}
                placeholder="Ex: Recebido ofício, encaminhar para análise de emendas 2027 / Agendar retorno…"
                className="input text-xs resize-none"
              />
            </div>
          </div>

          {/* BLOCO 2: Lista de Presentes (1 a N pessoas na mesma reunião) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                <UserCheck className="w-4 h-4 text-brand-600" />
                Indivíduos Presentes na Reunião ({attendees.length})
              </label>
              <button
                type="button"
                onClick={() => setAttendees((r) => [...r, emptyAttendee()])}
                className="btn-secondary text-xs py-1 px-2.5"
              >
                <Plus className="w-3.5 h-3.5" /> + Adicionar Pessoa na Comitiva
              </button>
            </div>

            <div className="border border-[#E2E8F0] rounded-xl overflow-visible bg-[#FAFAFA] divide-y divide-[#E2E8F0]">
              {attendees.map((row, idx) => {
                const suggestions =
                  activeSuggestRow === row._uid
                    ? getSuggestions(row.attendee_name, row.phone ?? '')
                    : [];

                return (
                  <div key={row._uid} className="p-3 space-y-2 relative">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-400 tabular">
                          #{idx + 1}
                        </span>
                        {row.matchedVisits && row.matchedVisits > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-semibold">
                            <Repeat className="w-3 h-3" /> Visitante recorrente: já esteve{' '}
                            {row.matchedVisits}× no gabinete!
                          </span>
                        ) : null}
                      </div>
                      {attendees.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAttendees((rs) => rs.filter((x) => x._uid !== row._uid))
                          }
                          className="text-slate-400 hover:text-brand-600 p-1"
                          title="Remover linha"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                      <div className="sm:col-span-2 relative">
                        <input
                          value={row.attendee_name}
                          onFocus={() => setActiveSuggestRow(row._uid)}
                          onChange={(e) => {
                            updateRow(row._uid, {
                              attendee_name: e.target.value,
                              matchedVisits: undefined,
                            });
                            setActiveSuggestRow(row._uid);
                          }}
                          placeholder="Nome completo *"
                          required={idx === 0}
                          className="input text-xs py-1.5"
                        />
                        {suggestions.length > 0 && (
                          <div className="absolute left-0 right-0 top-full mt-1 z-30 card-surface shadow-popover py-1 max-h-48 overflow-y-auto">
                            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase text-slate-400">
                              Já esteve no gabinete — clique p/ preencher
                            </div>
                            {suggestions.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => applySuggestedContact(row._uid, c)}
                                className="w-full text-left px-2.5 py-1.5 hover:bg-slate-50 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-slate-900 truncate">
                                    {c.full_name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {[c.organization_name, c.role_title, c.phone]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                </div>
                                <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-brand-50 text-brand-700">
                                  {c.visits_count}×
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <input
                          value={row.organization_name ?? ''}
                          onChange={(e) =>
                            updateRow(row._uid, { organization_name: e.target.value })
                          }
                          placeholder="Órgão / Entidade"
                          className="input text-xs py-1.5"
                        />
                      </div>

                      <div>
                        <input
                          value={row.role_title ?? ''}
                          onChange={(e) => updateRow(row._uid, { role_title: e.target.value })}
                          placeholder="Cargo (ex: Prefeito)"
                          className="input text-xs py-1.5"
                        />
                      </div>

                      <div>
                        <input
                          value={row.phone ?? ''}
                          onChange={(e) => updateRow(row._uid, { phone: e.target.value })}
                          placeholder="WhatsApp (DDD)"
                          className="input text-xs py-1.5"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 sm:col-span-1">
                        <input
                          value={row.locality_raw ?? ''}
                          onChange={(e) => updateRow(row._uid, { locality_raw: e.target.value })}
                          placeholder="Cidade/UF"
                          className="input text-xs py-1.5 px-2"
                        />
                        <input
                          value={row.social_handle ?? ''}
                          onChange={(e) => updateRow(row._uid, { social_handle: e.target.value })}
                          placeholder="@insta"
                          className="input text-xs py-1.5 px-2"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* BLOCO 3: Vínculo Direto com Demandas */}
          <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#FAFAFA] space-y-3">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={createDemand}
                onChange={(e) => setCreateDemand(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              />
              <Sparkles className="w-3.5 h-3.5 text-brand-600" />
              <span className="font-semibold text-slate-900">
                Gerar automaticamente uma Demanda vinculada a partir desta Pauta
              </span>
              <span className="text-slate-400">
                (desmarque quando for apenas visita de cortesia)
              </span>
            </label>

            {createDemand && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Tipo do Pedido
                  </label>
                  <select
                    value={demandType}
                    onChange={(e) => setDemandType(e.target.value)}
                    className="input text-xs py-1.5"
                  >
                    {DEMAND_TYPES.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Urgência
                  </label>
                  <select
                    value={urgency}
                    onChange={(e) => setUrgency(e.target.value)}
                    className="input text-xs py-1.5"
                  >
                    <option value="normal">Normal</option>
                    <option value="alta">Alta</option>
                    <option value="urgente">Urgente</option>
                    <option value="baixa">Baixa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    PL / PEC / Ofício (opcional)
                  </label>
                  <input
                    value={protocolNumber}
                    onChange={(e) => setProtocolNumber(e.target.value)}
                    placeholder="Ex: PL 2338/2023"
                    className="input text-xs py-1.5"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Foto opcional da folha assinada ou registro da reunião */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <label className="inline-flex items-center gap-2 cursor-pointer hover:text-slate-800">
              <span className="font-medium">Foto da folha assinada ou registro (opcional):</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                className="text-xs"
              />
            </label>
          </div>

          {error && (
            <p className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button type="button" onClick={() => onClose()} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button type="submit" disabled={pending} className="btn-primary text-xs">
              {pending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Salvando Folha…
                </>
              ) : (
                'Salvar Folha de Presença'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
