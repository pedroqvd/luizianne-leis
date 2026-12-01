'use client';

import { useState, useTransition } from 'react';
import {
  createPresenceRecord,
  updatePresenceRecord,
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
  Paperclip,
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

export interface MunicipalityOpt {
  id: number;
  ibge_code: string;
  name: string;
  votes_senado_2026?: number;
  rank_senado_2026?: number;
}

export interface StakeholderOpt {
  id: number;
  name: string;
  short_name: string | null;
  type: string;
  municipality_ibge: string | null;
  meetings_count?: number;
  demands_count?: number;
  emendas_pago_total?: number;
}

interface InitialPresenceData {
  id: number;
  location: string;
  reception_status?: string;
  date: string;
  pauta: string | null;
  encaminhamento: string | null;
  attended_by: string[] | null;
  sector: string | null;
  municipality_ibge?: string | null;
  stakeholder_id?: number | null;
  attachment_urls?: string[];
  attendees: Array<{
    attendee_name: string;
    organization_name: string | null;
    role_title: string | null;
    phone: string | null;
    email: string | null;
    social_handle: string | null;
    locality_raw: string | null;
    visits_count?: number;
  }>;
}

interface Props {
  contacts: DirectoryContact[];
  municipalities: MunicipalityOpt[];
  stakeholders: StakeholderOpt[];
  initial?: InitialPresenceData | null;
  defaultMunicipalityIbge?: string;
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
  { value: 'agricultura_recursos_hidricos', label: 'Agricultura & Hídricos' },
] as const;

const DEMAND_TYPES = [
  { value: 'pedido_emenda', label: 'Pedido de Emenda / Recurso' },
  { value: 'apoio_lei', label: 'Apoio a PL / PEC' },
  { value: 'audiencia_agenda', label: 'Audiência / Agenda' },
  { value: 'oficio_indicacao', label: 'Ofício / Ministério' },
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

export function PresenceForm({
  contacts,
  municipalities,
  stakeholders,
  initial,
  defaultMunicipalityIbge,
  onClose,
}: Props) {
  const isEdit = Boolean(initial?.id);
  const [receptionStatus, setReceptionStatus] = useState<'atendido' | 'na_recepcao'>(
    initial?.reception_status === 'na_recepcao' ? 'na_recepcao' : 'atendido',
  );
  const [location, setLocation] = useState<'brasilia' | 'fortaleza' | 'interior'>(
    (initial?.location as any) || 'brasilia',
  );
  const [date, setDate] = useState(
    initial?.date?.slice(0, 10) || new Date().toISOString().slice(0, 10),
  );
  const [attendedBy, setAttendedBy] = useState<string[]>(
    initial?.attended_by?.length ? initial.attended_by : ['Marinete'],
  );
  const [sector, setSector] = useState(initial?.sector || 'infraestrutura');
  const [municipalityIbge, setMunicipalityIbge] = useState(
    initial?.municipality_ibge || defaultMunicipalityIbge || '',
  );
  const [stakeholderId, setStakeholderId] = useState<string>(
    initial?.stakeholder_id ? String(initial.stakeholder_id) : '',
  );
  const [pauta, setPauta] = useState(initial?.pauta ?? '');
  const [encaminhamento, setEncaminhamento] = useState(initial?.encaminhamento ?? '');
  const [attendees, setAttendees] = useState<AttendeeRow[]>(
    initial?.attendees?.length
      ? initial.attendees.map((a) => ({
          _uid: Math.random().toString(36).slice(2, 9),
          attendee_name: a.attendee_name,
          organization_name: a.organization_name ?? '',
          role_title: a.role_title ?? '',
          phone: a.phone ?? '',
          locality_raw: a.locality_raw ?? '',
          social_handle: a.social_handle ?? a.email ?? '',
          matchedVisits: a.visits_count,
        }))
      : [emptyAttendee()],
  );
  const [activeSuggestRow, setActiveSuggestRow] = useState<string | null>(null);

  const [createDemand, setCreateDemand] = useState(!isEdit);
  const [demandType, setDemandType] = useState('pedido_emenda');
  const [urgency, setUrgency] = useState('normal');
  const [protocolNumber, setProtocolNumber] = useState('');

  const [attachmentUrls, setAttachmentUrls] = useState<string[]>(initial?.attachment_urls ?? []);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const filteredStakeholders = municipalityIbge
    ? stakeholders.filter(
        (s) => !s.municipality_ibge || s.municipality_ibge === municipalityIbge,
      )
    : stakeholders;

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

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const url = await uploadPresencePhoto(fd);
      setAttachmentUrls((prev) => [...prev, url]);
    } catch (err: any) {
      setError(err.message ?? 'Erro ao anexar arquivo.');
    } finally {
      setUploadingFile(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validAttendees = attendees.filter((a) => a.attendee_name.trim());
    if (validAttendees.length === 0) {
      setError('Informe ao menos 1 presente.');
      return;
    }
    setError('');

    const mappedAttendees = validAttendees.map((a) => {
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
    });

    startTransition(async () => {
      try {
        if (isEdit && initial) {
          const updated = await updatePresenceRecord(initial.id, {
            location,
            reception_status: receptionStatus,
            date,
            pauta,
            encaminhamento,
            attended_by: attendedBy,
            sector,
            municipality_ibge: municipalityIbge || '',
            stakeholder_id: stakeholderId ? Number(stakeholderId) : null,
            attachment_urls: attachmentUrls,
            attendees: mappedAttendees,
          });
          onClose(updated);
        } else {
          const record = await createPresenceRecord({
            location,
            reception_status: receptionStatus,
            date,
            type: 'reuniao',
            pauta: pauta || undefined,
            encaminhamento: encaminhamento || undefined,
            attended_by: attendedBy,
            sector,
            municipality_ibge: municipalityIbge || undefined,
            stakeholder_id: stakeholderId ? Number(stakeholderId) : null,
            attachment_urls: attachmentUrls,
            attendees: mappedAttendees,
            create_demand: {
              enabled:
                receptionStatus === 'atendido' &&
                createDemand &&
                Boolean(pauta.trim() || encaminhamento.trim()),
              demand_type: demandType,
              urgency,
              protocol_number: protocolNumber || undefined,
            },
          });
          onClose(record);
        }
      } catch (err: any) {
        setError(err.message ?? 'Erro ao salvar presença.');
      }
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-[2px]">
      <div className="card-surface shadow-popover w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-fade-in-up">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between bg-[#FAFAFA]">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-bold text-slate-900">
              {isEdit ? 'Editar Presença' : 'Nova Presença'}
            </h2>
            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setReceptionStatus('atendido')}
                className={`px-2.5 py-0.5 rounded-md font-semibold ${
                  receptionStatus === 'atendido'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600'
                }`}
              >
                Atendido
              </button>
              <button
                type="button"
                onClick={() => setReceptionStatus('na_recepcao')}
                className={`px-2.5 py-0.5 rounded-md font-semibold ${
                  receptionStatus === 'na_recepcao'
                    ? 'bg-amber-500 text-white'
                    : 'text-slate-600'
                }`}
              >
                Na Recepção Agora
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose()}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                <Calendar className="w-3 h-3 inline mr-1 text-slate-400" />
                Data *
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="input text-xs py-1.5"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                <MapPin className="w-3 h-3 inline mr-1 text-slate-400" />
                Local
              </label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value as any)}
                className="input text-xs py-1.5"
              >
                <option value="brasilia">Gabinete Brasília</option>
                <option value="fortaleza">Escritório Fortaleza</option>
                <option value="interior">Interior CE</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Município (CE)</label>
              <select
                value={municipalityIbge}
                onChange={(e) => setMunicipalityIbge(e.target.value)}
                className="input text-xs py-1.5"
              >
                <option value="">Outro / Nacional</option>
                {municipalities.map((m) => (
                  <option key={m.ibge_code} value={m.ibge_code}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Prefeitura / Instituição
              </label>
              <select
                value={stakeholderId}
                onChange={(e) => setStakeholderId(e.target.value)}
                className="input text-xs py-1.5"
              >
                <option value="">Automático / Avulso</option>
                {filteredStakeholders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.type === 'prefeitura' ? '🏛️ ' : '🏢 '}
                    {s.short_name ?? s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block font-semibold text-slate-700 mb-1">Setor</label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="input text-xs py-1.5"
              >
                {SECTORS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quem atendeu */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">Atendido por</label>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Pauta</label>
              <textarea
                rows={2}
                value={pauta}
                onChange={(e) => setPauta(e.target.value)}
                placeholder="Assunto ou pleito tratado…"
                className="input text-xs resize-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Encaminhamento</label>
              <textarea
                rows={2}
                value={encaminhamento}
                onChange={(e) => setEncaminhamento(e.target.value)}
                placeholder="Despacho ou retorno combinado…"
                className="input text-xs resize-none"
              />
            </div>
          </div>

          {/* Lista de Presentes */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                <UserCheck className="w-4 h-4 text-brand-600" />
                Presentes ({attendees.length})
              </label>
              <button
                type="button"
                onClick={() => setAttendees((r) => [...r, emptyAttendee()])}
                className="btn-secondary text-xs py-1 px-2.5"
              >
                <Plus className="w-3.5 h-3.5" /> + Pessoa
              </button>
            </div>

            <div className="border border-[#E2E8F0] rounded-xl overflow-visible bg-[#FAFAFA] divide-y divide-[#E2E8F0]">
              {attendees.map((row, idx) => {
                const suggestions =
                  activeSuggestRow === row._uid
                    ? getSuggestions(row.attendee_name, row.phone ?? '')
                    : [];

                return (
                  <div key={row._uid} className="p-2.5 space-y-1.5 relative">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-400 tabular">
                          #{idx + 1}
                        </span>
                        {row.matchedVisits && row.matchedVisits > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                            <Repeat className="w-2.5 h-2.5" /> Já esteve {row.matchedVisits}×
                          </span>
                        ) : null}
                      </div>
                      {attendees.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAttendees((rs) => rs.filter((x) => x._uid !== row._uid))
                          }
                          className="text-slate-400 hover:text-brand-600 p-0.5"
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
                          <div className="absolute left-0 right-0 top-full mt-1 z-30 card-surface shadow-popover py-1 max-h-44 overflow-y-auto">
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

                      <input
                        value={row.organization_name ?? ''}
                        onChange={(e) =>
                          updateRow(row._uid, { organization_name: e.target.value })
                        }
                        placeholder="Órgão / Entidade"
                        className="input text-xs py-1.5"
                      />
                      <input
                        value={row.role_title ?? ''}
                        onChange={(e) => updateRow(row._uid, { role_title: e.target.value })}
                        placeholder="Cargo"
                        className="input text-xs py-1.5"
                      />
                      <input
                        value={row.phone ?? ''}
                        onChange={(e) => updateRow(row._uid, { phone: e.target.value })}
                        placeholder="WhatsApp (DDD)"
                        className="input text-xs py-1.5"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          value={row.locality_raw ?? ''}
                          onChange={(e) => updateRow(row._uid, { locality_raw: e.target.value })}
                          placeholder="Cidade"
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

          {!isEdit && receptionStatus === 'atendido' && (
            <div className="p-3 rounded-xl border border-[#E2E8F0] bg-[#FAFAFA] space-y-2.5">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={createDemand}
                  onChange={(e) => setCreateDemand(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600"
                />
                <Sparkles className="w-3.5 h-3.5 text-brand-600" />
                <span className="font-semibold text-slate-900">
                  Gerar Demanda vinculada a partir desta Pauta
                </span>
              </label>

              {createDemand && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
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
                  <select
                    value={urgency}
                    onChange={(e) => setUrgency(e.target.value)}
                    className="input text-xs py-1.5"
                  >
                    <option value="normal">Urgência Normal</option>
                    <option value="alta">Urgência Alta</option>
                    <option value="urgente">Urgente</option>
                  </select>
                  <input
                    value={protocolNumber}
                    onChange={(e) => setProtocolNumber(e.target.value)}
                    placeholder="PL / PEC / Ofício (opcional)"
                    className="input text-xs py-1.5"
                  />
                </div>
              )}
            </div>
          )}

          {/* Anexos (Foto da folha assinada ou PDF de ofício) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-secondary text-xs py-1 px-2.5 cursor-pointer">
                {uploadingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Paperclip className="w-3.5 h-3.5" />
                )}
                Anexar Folha / Ofício (PDF ou Foto)
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              {attachmentUrls.map((u, i) => (
                <span
                  key={u}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700"
                >
                  <a href={u} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    Anexo #{i + 1}
                  </a>
                  <button
                    type="button"
                    onClick={() => setAttachmentUrls((arr) => arr.filter((x) => x !== u))}
                    className="text-slate-400 hover:text-brand-600 ml-1"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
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
            <button type="submit" disabled={pending || uploadingFile} className="btn-primary text-xs">
              {pending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Salvando…
                </>
              ) : isEdit ? (
                'Salvar Alterações'
              ) : (
                'Salvar Presença'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
