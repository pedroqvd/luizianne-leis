'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  deletePresenceRecord,
  createDemandFromPresence,
  importPresenceSpreadsheetAction,
  updateReceptionPinAction,
} from '@/app/(app)/actions/presenca';
import {
  PresenceForm,
  type DirectoryContact,
  type MunicipalityOpt,
  type StakeholderOpt,
} from './PresenceForm';
import { parseCabinetAttendanceFile, type ParsedSheetMeeting } from './xlsx-sheet-parser';
import { formatCompactBRL } from '@/lib/utils';
import {
  Plus,
  Trash2,
  Calendar,
  Loader2,
  Search,
  Users,
  ClipboardList,
  Printer,
  Upload,
  Phone,
  Repeat,
  ArrowUpRight,
  Sparkles,
  CheckCircle2,
  Pencil,
  Download,
  BellRing,
  Paperclip,
  KeyRound,
  X,
} from 'lucide-react';

export interface AttendeeRowView {
  id: number;
  presence_id: number;
  contact_id: number | null;
  attendee_name: string;
  organization_name: string | null;
  role_title: string | null;
  phone: string | null;
  email: string | null;
  social_handle: string | null;
  locality_raw: string | null;
  municipality_name?: string | null;
  municipality_ibge?: string | null;
  visits_count?: number;
}

export interface LinkedDemandStub {
  id: number;
  presence_id: number;
  title: string;
  status: string;
  demand_type: string;
  protocol_number: string | null;
}

export interface PresenceRecordView {
  id: number;
  location: string;
  reception_status?: string;
  date: string;
  date_is_approx?: boolean;
  type: string;
  title: string | null;
  pauta: string | null;
  encaminhamento: string | null;
  attended_by: string[] | null;
  attendees_count: number;
  participants?: string | null;
  sector: string | null;
  notes: string | null;
  photo_url: string | null;
  attachment_urls?: string[];
  municipality_id?: number | null;
  municipality_name?: string | null;
  municipality_ibge?: string | null;
  stakeholder_id?: number | null;
  stakeholder_name?: string | null;
  stakeholder_type?: string | null;
  attendees: AttendeeRowView[];
  demands: LinkedDemandStub[];
}

interface Props {
  isAdmin: boolean;
  records: PresenceRecordView[];
  contacts: DirectoryContact[];
  municipalities: MunicipalityOpt[];
  stakeholders: StakeholderOpt[];
  receptionPin: string;
  initialTab?: string;
  initialQuery?: string;
  initialMunicipalityIbge?: string;
}

function fmtDateShort(iso: string, approx?: boolean) {
  if (!iso) return '—';
  if (approx) {
    const [y, m] = iso.split('-');
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    return `${months[Math.max(0, Number(m) - 1)]}/${y}`;
  }
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y.slice(2)}`;
}

function waGreetingHref(phone?: string | null, name?: string | null, pauta?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.startsWith('55') ? digits : `55${digits.slice(0, 11)}`;
  const firstName = (name ?? '').split(' ')[0] || '';
  const msg = `Olá${firstName ? ` ${firstName}` : ''}! Aqui é da assessoria do Gabinete da Senadora Luizianne Lins${pauta ? ` sobre "${pauta.slice(0, 80)}"` : ''}.`;
  return `https://wa.me/${full}?text=${encodeURIComponent(msg)}`;
}

export function PresenceClient({
  isAdmin,
  records: initialRecords,
  contacts,
  municipalities,
  stakeholders,
  receptionPin: initialPin,
  initialTab,
  initialQuery,
  initialMunicipalityIbge,
}: Props) {
  const router = useRouter();
  const [records, setRecords] = useState<PresenceRecordView[]>(initialRecords);
  const [activeTab, setActiveTab] = useState<'livro' | 'visitantes' | 'folha'>(
    initialTab === 'visitantes' ? 'visitantes' : initialTab === 'folha' ? 'folha' : 'livro',
  );
  const [search, setSearch] = useState(initialQuery ?? '');
  const [munFilter, setMunFilter] = useState(initialMunicipalityIbge ?? '');
  const [yearFilter, setYearFilter] = useState<'todos' | '2026' | '2025'>('todos');
  const [advisorFilter, setAdvisorFilter] = useState<string>('todos');
  const [onlyRecurring, setOnlyRecurring] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState<PresenceRecordView | null>(null);
  const [drawerRecord, setDrawerRecord] = useState<PresenceRecordView | null>(null);

  // Mini-form p/ 1 Presença -> N Demandas dentro do Drawer
  const [newDemTitle, setNewDemTitle] = useState('');
  const [newDemType, setNewDemType] = useState('pedido_emenda');
  const [newDemUrgency, setNewDemUrgency] = useState('normal');

  const [sheetHeaderCasa, setSheetHeaderCasa] = useState<'senado' | 'camara'>('senado');
  const [pinInput, setPinInput] = useState(initialPin);
  const [parsedPreview, setParsedPreview] = useState<{
    fileName: string;
    meetings: ParsedSheetMeeting[];
    skippedCalls: number;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const munByIbge = useMemo(() => {
    const map = new Map<string, MunicipalityOpt>();
    for (const m of municipalities) map.set(m.ibge_code, m);
    return map;
  }, [municipalities]);

  const stkById = useMemo(() => {
    const map = new Map<number, StakeholderOpt>();
    for (const s of stakeholders) map.set(s.id, s);
    return map;
  }, [stakeholders]);

  const waitingInReception = useMemo(
    () => records.filter((r) => r.reception_status === 'na_recepcao'),
    [records],
  );

  const totalAttendeeSignIns = useMemo(
    () =>
      records.reduce(
        (acc, r) => acc + Math.max(r.attendees?.length || r.attendees_count || 1, 1),
        0,
      ),
    [records],
  );
  const recurringContactsCount = useMemo(
    () => contacts.filter((c) => c.visits_count >= 2).length,
    [contacts],
  );
  const totalLinkedDemands = useMemo(
    () => records.reduce((acc, r) => acc + (r.demands?.length ?? 0), 0),
    [records],
  );

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (munFilter && r.municipality_ibge !== munFilter) {
        const anyAttMun = (r.attendees ?? []).some((a) => a.municipality_ibge === munFilter);
        if (!anyAttMun) return false;
      }
      if (yearFilter !== 'todos' && !r.date.startsWith(yearFilter)) return false;
      if (advisorFilter !== 'todos') {
        const advs = r.attended_by ?? [];
        if (!advs.some((a) => a.toLowerCase().includes(advisorFilter.toLowerCase()))) return false;
      }
      if (!q) return true;
      const hay = [
        r.pauta,
        r.encaminhamento,
        r.title,
        r.municipality_name,
        r.stakeholder_name,
        ...(r.attended_by ?? []),
        ...(r.attendees ?? []).flatMap((a) => [
          a.attendee_name,
          a.organization_name,
          a.role_title,
          a.phone,
          a.locality_raw,
          a.social_handle,
        ]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [records, search, munFilter, yearFilter, advisorFilter]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (munFilter && c.municipality_ibge !== munFilter) return false;
      if (onlyRecurring && c.visits_count < 2) return false;
      if (!q) return true;
      return [
        c.full_name,
        c.organization_name,
        c.role_title,
        c.phone,
        c.email,
        c.social_handle,
        c.municipality_name,
        c.locality_raw,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [contacts, search, munFilter, onlyRecurring]);

  function getPreMeetingBriefing(r: PresenceRecordView) {
    const mun = r.municipality_ibge ? munByIbge.get(r.municipality_ibge) : undefined;
    const stk = r.stakeholder_id ? stkById.get(r.stakeholder_id) : undefined;
    const prefStk = r.municipality_ibge
      ? stakeholders.find(
          (s) => s.municipality_ibge === r.municipality_ibge && s.type === 'prefeitura',
        )
      : undefined;
    const maxPersonVisits = Math.max(
      1,
      ...(r.attendees ?? []).map((a) => a.visits_count ?? 1),
    );
    return {
      maxPersonVisits,
      stkMeetings: stk?.meetings_count ?? prefStk?.meetings_count ?? 0,
      stkDemands: stk?.demands_count ?? prefStk?.demands_count ?? 0,
      stkPaid: stk?.emendas_pago_total ?? prefStk?.emendas_pago_total ?? 0,
      votes2026: mun?.votes_senado_2026 ?? 0,
      rank2026: mun?.rank_senado_2026 ?? null,
    };
  }

  function handleDelete(id: number) {
    if (!confirm('Remover esta presença e suas assinaturas?')) return;
    setErrorMsg(null);
    startTransition(async () => {
      try {
        await deletePresenceRecord(id);
        setRecords((rs) => rs.filter((x) => x.id !== id));
        if (drawerRecord?.id === id) setDrawerRecord(null);
      } catch (e: any) {
        setErrorMsg(e.message ?? 'Erro ao remover registro.');
      }
    });
  }

  function handleAddDemandToPresence(presenceId: number, customTitle?: string) {
    setErrorMsg(null);
    startTransition(async () => {
      try {
        const dem = await createDemandFromPresence(presenceId, {
          title: customTitle || undefined,
          demand_type: newDemType,
          urgency: newDemUrgency,
        });
        const stub: LinkedDemandStub = {
          id: dem.id,
          presence_id: presenceId,
          title: dem.title,
          status: dem.status,
          demand_type: dem.demand_type,
          protocol_number: dem.protocol_number,
        };
        setRecords((rs) =>
          rs.map((r) => (r.id === presenceId ? { ...r, demands: [...(r.demands ?? []), stub] } : r)),
        );
        setDrawerRecord((dr) =>
          dr && dr.id === presenceId ? { ...dr, demands: [...(dr.demands ?? []), stub] } : dr,
        );
        setNewDemTitle('');
        setFeedback('Demanda criada e vinculada à reunião.');
      } catch (e: any) {
        setErrorMsg(e.message ?? 'Erro ao criar demanda.');
      }
    });
  }

  function handleExportCsv() {
    const header = [
      'Data',
      'Local',
      'Municipio',
      'Instituicao',
      'Atendido_Por',
      'Pauta',
      'Encaminhamento',
      'Presentes',
      'Demandas_Vinculadas',
    ];
    const lines = filteredRecords.map((r) => {
      const cols = [
        r.date,
        r.location,
        r.municipality_name ?? '',
        r.stakeholder_name ?? '',
        (r.attended_by ?? []).join(' / '),
        r.pauta ?? '',
        r.encaminhamento ?? '',
        (r.attendees ?? [])
          .map((a) => `${a.attendee_name}${a.phone ? ` (${a.phone})` : ''}`)
          .join('; '),
        String(r.demands?.length ?? 0),
      ];
      return cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';');
    });
    const csv = '\uFEFF' + [header.join(';'), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `presencas-gabinete-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const res = await parseCabinetAttendanceFile(file);
      setParsedPreview({
        fileName: file.name,
        meetings: res.meetings,
        skippedCalls: res.skippedCalls,
      });
    } catch (err: any) {
      setErrorMsg(err.message ?? 'Erro ao ler planilha.');
    }
  }

  function handleConfirmImport() {
    if (!parsedPreview) return;
    startTransition(async () => {
      try {
        const res = await importPresenceSpreadsheetAction(parsedPreview.meetings);
        setFeedback(
          `${res.importedMeetings} reuniões e ${res.importedAttendees} assinaturas importadas!`,
        );
        setParsedPreview(null);
        router.refresh();
      } catch (err: any) {
        setErrorMsg(err.message ?? 'Falha ao importar planilha.');
      }
    });
  }

  function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        await updateReceptionPinAction(pinInput);
        setFeedback(`PIN da recepção atualizado para ${pinInput}.`);
      } catch (err: any) {
        setErrorMsg(err.message ?? 'Erro ao atualizar PIN.');
      }
    });
  }

  function handlePrintOfficialSheet() {
    const w = window.open('', '_blank', 'width=1050,height=780');
    if (!w) return;
    const isSenado = sheetHeaderCasa === 'senado';
    const casaTitle = isSenado ? 'SENADO FEDERAL' : 'CÂMARA DOS DEPUTADOS';
    const subTitle = isSenado
      ? 'Gabinete da Senadora Luizianne Lins — REDE/CE'
      : 'Gabinete da Deputada Federal Luizianne Lins — REDE/CE';
    const footerText = isSenado
      ? 'Senado Federal | Praça dos Três Poderes | Brasília/DF — Gabinete da Senadora Luizianne Lins (REDE/CE)'
      : 'Câmara dos Deputados | Anexo IV - Gabinete 713 | CEP 70160-900 - Brasília/DF';

    const emptyRowsHtml = Array.from({ length: 8 })
      .map(
        () =>
          `<tr><td style="height:38px"></td><td></td><td></td><td></td><td></td><td></td></tr>`,
      )
      .join('');

    w.document.write(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8" /><title>Folha de Presença</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; }
  body { margin: 0; padding: 6px; }
  .hdr { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
  .meta-grid { display: grid; grid-template-columns: 150px 210px 1fr; gap: 10px; margin-bottom: 8px; font-size: 11px; }
  .box-line { border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 8px; }
  .lbl { font-weight: 700; text-transform: uppercase; font-size: 10px; color: #475569; display: block; margin-bottom: 3px; }
  .pauta-box { border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 8px; margin-bottom: 8px; min-height: 42px; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th { background: #f1f5f9; border: 1px solid #334155; padding: 7px 6px; font-size: 10px; font-weight: 800; text-transform: uppercase; text-align: left; }
  td { border: 1px solid #64748b; padding: 5px 6px; font-size: 11px; }
  .ftr { margin-top: 10px; padding-top: 6px; border-top: 1px solid #cbd5e1; text-align: center; font-size: 10px; color: #475569; }
</style></head><body>
  <div class="hdr">
    <div><div style="font-size:16px;font-weight:800">${casaTitle}</div><div style="font-size:12px;color:#334155">${subTitle}</div></div>
    <div style="text-align:right;font-size:11px"><strong>LISTA DE PRESENÇA OFICIAL</strong></div>
  </div>
  <div class="meta-grid">
    <div class="box-line"><span class="lbl">Data</span>____ / ____ / 202___</div>
    <div class="box-line"><span class="lbl">Tipo</span>☐ Emenda &nbsp; ☐ PL/PEC &nbsp; ☐ Agenda &nbsp; ☐ Outro</div>
    <div class="box-line"><span class="lbl">Atendido por</span>☐ Senadora &nbsp; ☐ Marinete &nbsp; ☐ Afonso &nbsp; ☐ Karla &nbsp; ☐ Nágela &nbsp; ☐ Outro: _______</div>
  </div>
  <div class="pauta-box"><span class="lbl">Pauta:</span></div>
  <div class="pauta-box"><span class="lbl">Encaminhamentos:</span></div>
  <table><thead><tr><th style="width:24%">Nome Completo</th><th style="width:20%">Órgão / Entidade</th><th style="width:14%">Cargo</th><th style="width:14%">WhatsApp (DDD)</th><th style="width:13%">Município / UF</th><th style="width:15%">@Instagram / E-mail</th></tr></thead><tbody>${emptyRowsHtml}</tbody></table>
  <div class="ftr">${footerText}</div>
  <script>window.onload = () => { window.print(); };</script>
</body></html>`);
    w.document.close();
  }

  return (
    <div className="space-y-4 animate-fade-in-up">
      {/* Topo Minimalista */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="page-title">Presença</h1>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('folha')}
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <Printer className="w-3.5 h-3.5" /> Folha A4 / Recepção
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingRecord(null);
              setShowForm(true);
            }}
            className="btn-primary text-xs py-1.5 px-3.5"
          >
            <Plus className="w-3.5 h-3.5" /> Nova Presença
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> {feedback}
          </span>
          <button onClick={() => setFeedback(null)}>✕</button>
        </div>
      )}

      {errorMsg && (
        <div className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-xl px-4 py-2">
          {errorMsg}
        </div>
      )}

      {/* FILA DA RECEPÇÃO AGORA + BRIEFING AUTOMÁTICO DE 3 LINHAS */}
      {waitingInReception.length > 0 && (
        <div className="card-surface border-amber-300 bg-amber-50/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800">
              <BellRing className="w-4 h-4 text-amber-600 animate-pulse" />
              Na Recepção Agora ({waitingInReception.length})
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {waitingInReception.map((w) => {
              const brief = getPreMeetingBriefing(w);
              const lead = w.attendees?.[0];
              return (
                <div
                  key={w.id}
                  className="bg-white rounded-xl border border-amber-200 p-3.5 flex flex-col justify-between gap-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900">
                        {lead?.attendee_name ?? w.participants ?? 'Visitante'}
                        {(w.attendees?.length ?? 0) > 1 && (
                          <span className="ml-1 text-slate-400 font-normal">
                            +{w.attendees.length - 1} na comitiva
                          </span>
                        )}
                      </p>
                      <p className="text-slate-500">
                        {[lead?.organization_name, lead?.role_title, w.municipality_name]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRecord({ ...w, reception_status: 'atendido' });
                        setShowForm(true);
                      }}
                      className="btn-primary text-xs py-1 px-2.5 shrink-0"
                    >
                      Atender
                    </button>
                  </div>

                  {/* Briefing Automático de 3 Linhas */}
                  <div className="rounded-lg bg-[#FAFAFA] border border-[#E2E8F0] p-2.5 space-y-1 text-[11px] text-slate-600">
                    <p>
                      <strong>1. Recorrência:</strong> Pessoa {brief.maxPersonVisits}× no gabinete ·
                      Entidade/Prefeitura {brief.stkMeetings}× presenças
                    </p>
                    <p>
                      <strong>2. Pedidos anteriores:</strong> {brief.stkDemands} demanda(s) registrada(s)
                    </p>
                    <p>
                      <strong>3. Município:</strong>{' '}
                      {brief.votes2026 > 0
                        ? `${brief.votes2026.toLocaleString('pt-BR')} votos Senado 2026 (${brief.rank2026}º)`
                        : 'Nacional / Outro estado'}{' '}
                      · Pago: {formatCompactBRL(brief.stkPaid)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* KPIs Minimalistas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="stat-card py-3.5">
          <p className="section-label">Reuniões</p>
          <p className="text-2xl font-bold text-slate-900 tabular mt-0.5">{records.length}</p>
        </div>
        <div className="stat-card py-3.5">
          <p className="section-label">Assinaturas</p>
          <p className="text-2xl font-bold text-slate-900 tabular mt-0.5">
            {totalAttendeeSignIns}{' '}
            <span className="text-xs font-normal text-slate-400">({contacts.length} únicos)</span>
          </p>
        </div>
        <div className="stat-card py-3.5">
          <p className="section-label">Recorrentes (2×+)</p>
          <p className="text-2xl font-bold text-amber-600 tabular mt-0.5">
            {recurringContactsCount}
          </p>
        </div>
        <div className="stat-card py-3.5">
          <p className="section-label">Demandas Geradas</p>
          <p className="text-2xl font-bold text-brand-600 tabular mt-0.5">{totalLinkedDemands}</p>
        </div>
      </div>

      {/* Barra de Abas + Filtros Enxutos */}
      <div className="card-surface p-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('livro')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'livro' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Reuniões ({filteredRecords.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('visitantes')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'visitantes'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Indivíduos ({filteredContacts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('folha')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'folha' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            Folha A4 & Recepção
          </button>
        </div>

        {activeTab !== 'folha' && (
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'livro' && (
              <>
                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value as any)}
                  className="input text-xs py-1.5 px-2.5 w-auto"
                >
                  <option value="todos">Todos os anos</option>
                  <option value="2026">2026</option>
                  <option value="2025">2025</option>
                </select>
                <select
                  value={advisorFilter}
                  onChange={(e) => setAdvisorFilter(e.target.value)}
                  className="input text-xs py-1.5 px-2.5 w-auto"
                >
                  <option value="todos">Toda equipe</option>
                  <option value="Senadora">Senadora</option>
                  <option value="Marinete">Marinete</option>
                  <option value="Afonso">Afonso</option>
                  <option value="Karla">Karla Karam</option>
                  <option value="Nágela">Nágela</option>
                </select>
              </>
            )}

            <select
              value={munFilter}
              onChange={(e) => setMunFilter(e.target.value)}
              className="input text-xs py-1.5 px-2.5 w-auto max-w-[160px]"
            >
              <option value="">Todos municípios</option>
              {municipalities.map((m) => (
                <option key={m.ibge_code} value={m.ibge_code}>
                  {m.name}
                </option>
              ))}
            </select>

            <div className="relative min-w-[210px] sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar…"
                className="input text-xs pl-8 pr-7 py-1.5"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ABA 1: TABELA EXECUTIVA DENSA DE 1 LINHA POR REUNIÃO (~20 reuniões por tela!) */}
      {activeTab === 'livro' && (
        <div className="card-surface overflow-hidden">
          {filteredRecords.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-400">
              Nenhuma reunião encontrada.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-dense text-xs">
                <thead>
                  <tr>
                    <th className="w-24">Data</th>
                    <th>Presente Principal</th>
                    <th>Órgão / Município</th>
                    <th>Pauta</th>
                    <th>Equipe</th>
                    <th>Demandas</th>
                    <th className="text-right w-16">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((r) => {
                    const lead = r.attendees?.[0];
                    const extraCount = Math.max((r.attendees?.length ?? 1) - 1, 0);
                    const demCount = r.demands?.length ?? 0;
                    const maxRec = Math.max(0, ...(r.attendees ?? []).map((a) => a.visits_count ?? 0));

                    return (
                      <tr
                        key={r.id}
                        onClick={() => setDrawerRecord(r)}
                        className="cursor-pointer"
                      >
                        <td className="tabular font-medium text-slate-700 whitespace-nowrap">
                          {fmtDateShort(r.date, r.date_is_approx)}
                        </td>

                        <td className="max-w-[220px]">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-slate-900 truncate">
                              {lead?.attendee_name ?? r.participants ?? '—'}
                            </span>
                            {extraCount > 0 && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold tabular">
                                +{extraCount}
                              </span>
                            )}
                            {maxRec >= 2 && (
                              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-bold tabular">
                                <Repeat className="w-2.5 h-2.5" /> {maxRec}×
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="max-w-[210px]">
                          <p className="text-slate-800 truncate">
                            {r.stakeholder_name ?? lead?.organization_name ?? '—'}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {r.municipality_name
                              ? `${r.municipality_name}/CE`
                              : lead?.locality_raw || ''}
                          </p>
                        </td>

                        <td className="max-w-[300px]">
                          <p className="text-slate-800 line-clamp-1">
                            {r.pauta || r.encaminhamento || 'Atendimento institucional'}
                          </p>
                          {r.encaminhamento && r.pauta && (
                            <p className="text-[11px] text-slate-400 line-clamp-1">
                              ↳ {r.encaminhamento}
                            </p>
                          )}
                        </td>

                        <td className="whitespace-nowrap">
                          {(r.attended_by?.length ?? 0) > 0 ? (
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[11px] font-medium">
                              {r.attended_by![0]}
                              {r.attended_by!.length > 1 ? ` +${r.attended_by!.length - 1}` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        <td onClick={(e) => e.stopPropagation()}>
                          {demCount > 0 ? (
                            <Link
                              href={`/demandas?id=${r.demands[0].id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold"
                            >
                              <ClipboardList className="w-3 h-3" />
                              {demCount} {demCount === 1 ? 'demanda' : 'demandas'}
                            </Link>
                          ) : (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => handleAddDemandToPresence(r.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E2E8F0] text-slate-500 hover:text-brand-700 hover:border-brand-200 text-[11px]"
                            >
                              <Sparkles className="w-2.5 h-2.5 text-brand-600" /> + Demanda
                            </button>
                          )}
                        </td>

                        <td className="text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRecord(r);
                              setShowForm(true);
                            }}
                            className="p-1 rounded text-slate-400 hover:text-slate-800"
                            title="Editar reunião"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ABA 2: DIRETÓRIO DE INDIVÍDUOS */}
      {activeTab === 'visitantes' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-end text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-600">
              <input
                type="checkbox"
                checked={onlyRecurring}
                onChange={(e) => setOnlyRecurring(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Apenas recorrentes (2×+)
            </label>
          </div>

          <div className="card-surface overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table-dense text-xs">
                <thead>
                  <tr>
                    <th>Indivíduo</th>
                    <th>Órgão / Entidade</th>
                    <th>Cargo</th>
                    <th>Localidade</th>
                    <th>WhatsApp</th>
                    <th>Redes / E-mail</th>
                    <th className="text-center">Visitas</th>
                    <th className="text-right">Última</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredContacts.map((c) => {
                    const wa = waGreetingHref(c.phone, c.full_name);
                    return (
                      <tr key={c.id}>
                        <td className="font-semibold text-slate-900">{c.full_name}</td>
                        <td>{c.organization_name ?? '—'}</td>
                        <td className="text-slate-500">{c.role_title ?? '—'}</td>
                        <td>
                          {c.municipality_name ? (
                            <Link
                              href={`/territorio?municipio=${c.municipality_ibge ?? ''}`}
                              className="text-brand-700 hover:underline font-medium"
                            >
                              {c.municipality_name}/CE
                            </Link>
                          ) : (
                            c.locality_raw ?? '—'
                          )}
                        </td>
                        <td className="tabular">
                          {c.phone ? (
                            wa ? (
                              <a
                                href={wa}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                              >
                                <Phone className="w-3 h-3" /> {c.phone}
                              </a>
                            ) : (
                              c.phone
                            )
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="text-slate-500">
                          {c.social_handle
                            ? c.social_handle.startsWith('@')
                              ? c.social_handle
                              : `@${c.social_handle}`
                            : c.email ?? '—'}
                        </td>
                        <td className="text-center tabular">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              c.visits_count >= 2
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {c.visits_count}×
                          </span>
                        </td>
                        <td className="text-right tabular text-slate-500">
                          {c.last_visit_at ? fmtDateShort(c.last_visit_at) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ABA 3: FOLHA OFICIAL A4 + AUTO CHECK-IN /RECEPCAO + IMPORTAR .XLSX */}
      {activeTab === 'folha' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="card-surface p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Folha Oficial A4</h2>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSheetHeaderCasa('senado')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  sheetHeaderCasa === 'senado'
                    ? 'bg-brand-600 text-white'
                    : 'bg-[#FAFAFA] text-slate-600 border border-[#E2E8F0]'
                }`}
              >
                Senado Federal
              </button>
              <button
                type="button"
                onClick={() => setSheetHeaderCasa('camara')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  sheetHeaderCasa === 'camara'
                    ? 'bg-slate-900 text-white'
                    : 'bg-[#FAFAFA] text-slate-600 border border-[#E2E8F0]'
                }`}
              >
                Câmara (Transição)
              </button>
            </div>
            <button
              type="button"
              onClick={handlePrintOfficialSheet}
              className="btn-primary w-full justify-center text-xs"
            >
              <Printer className="w-3.5 h-3.5" /> Imprimir Folha A4
            </button>
          </div>

          <div className="card-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Auto Check-in na Recepção</h2>
              <Link
                href="/recepcao"
                target="_blank"
                className="text-xs font-semibold text-brand-700 hover:underline inline-flex items-center gap-1"
              >
                Abrir /recepcao <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <p className="text-xs text-slate-500">
              Link isolado para tablet ou QR Code na recepção. O visitante informa o PIN abaixo e cai direto na fila.
            </p>
            {isAdmin && (
              <form onSubmit={handleSavePin} className="flex items-center gap-2 pt-1">
                <div className="relative flex-1">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="PIN (6-8 dígitos)"
                    className="input text-xs pl-8 font-mono tracking-widest py-1.5"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPinInput(String(Math.floor(100000 + Math.random() * 900000)))
                  }
                  className="btn-secondary text-xs py-1.5"
                  title="Gerar código numérico aleatório de 6 dígitos"
                >
                  Gerar
                </button>
                <button type="submit" disabled={pending} className="btn-primary text-xs py-1.5">
                  Salvar PIN
                </button>
              </form>
            )}
          </div>

          <div className="card-surface p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Importar Planilha (.xlsx / .csv)</h2>
            <label className="flex flex-col items-center justify-center border border-dashed border-[#E2E8F0] hover:border-brand-400 rounded-xl p-4 bg-[#FAFAFA] cursor-pointer text-center">
              <Upload className="w-5 h-5 text-slate-400 mb-1" />
              <span className="text-xs font-semibold text-slate-700">Selecionar arquivo</span>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={handleFileSelected}
                className="hidden"
              />
            </label>

            {parsedPreview && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs">
                <p className="text-emerald-900 font-medium">
                  {parsedPreview.meetings.length} reuniões ·{' '}
                  {parsedPreview.meetings.reduce((a, m) => a + m.attendees.length, 0)} presentes
                </p>
                <button
                  type="button"
                  disabled={pending}
                  onClick={handleConfirmImport}
                  className="btn-primary w-full justify-center text-xs py-1.5"
                >
                  {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Confirmar Importação'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DRAWER LATERAL DA REUNIÃO (Detalhes + Comitiva + 1 Presença -> N Demandas) */}
      {drawerRecord && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
          onClick={() => setDrawerRecord(null)}
        >
          <div
            className="w-full max-w-xl bg-white h-full border-l border-[#E2E8F0] shadow-popover overflow-y-auto p-5 sm:p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
              <div>
                <span className="section-label">
                  {fmtDateShort(drawerRecord.date, drawerRecord.date_is_approx)} ·{' '}
                  {drawerRecord.municipality_name ?? 'Gabinete'}
                </span>
                <h2 className="text-base font-bold text-slate-900 mt-1">
                  {drawerRecord.pauta || drawerRecord.title || 'Atendimento Presencial'}
                </h2>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const target = drawerRecord;
                    setDrawerRecord(null);
                    setEditingRecord(target);
                    setShowForm(true);
                  }}
                  className="btn-secondary text-xs py-1 px-2.5"
                >
                  <Pencil className="w-3.5 h-3.5" /> Editar
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(drawerRecord.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600"
                  title="Excluir"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerRecord(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {drawerRecord.encaminhamento && (
              <div className="p-3 rounded-xl bg-[#FAFAFA] border border-[#E2E8F0] text-xs">
                <span className="section-label block mb-1">Encaminhamento</span>
                <p className="text-slate-800">{drawerRecord.encaminhamento}</p>
              </div>
            )}

            {/* Lista completa da comitiva com WhatsApp 1-clique */}
            <div className="space-y-2">
              <span className="section-label block">
                Indivíduos Presentes ({drawerRecord.attendees?.length ?? 0})
              </span>
              <div className="border border-[#E2E8F0] rounded-xl overflow-hidden divide-y divide-slate-100 text-xs">
                {(drawerRecord.attendees ?? []).map((a) => {
                  const wa = waGreetingHref(a.phone, a.attendee_name, drawerRecord.pauta);
                  return (
                    <div
                      key={a.id}
                      className="p-3 flex items-center justify-between gap-2 bg-white"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {a.attendee_name}
                          {(a.visits_count ?? 0) >= 2 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-bold">
                              {a.visits_count}×
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {[a.organization_name, a.role_title, a.municipality_name ?? a.locality_raw]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                      {wa ? (
                        <a
                          href={wa}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary text-[11px] py-1 px-2.5 text-emerald-700 border-emerald-200 shrink-0"
                        >
                          <Phone className="w-3 h-3" /> WhatsApp
                        </a>
                      ) : a.phone ? (
                        <span className="text-slate-500 tabular">{a.phone}</span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Anexos */}
            {(drawerRecord.attachment_urls?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-2 text-xs">
                {drawerRecord.attachment_urls!.map((u, idx) => (
                  <a
                    key={u}
                    href={u}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary text-xs py-1 px-2.5"
                  >
                    <Paperclip className="w-3 h-3" /> Abrir Anexo #{idx + 1}
                  </a>
                ))}
              </div>
            )}

            {/* 1 Presença -> N Demandas */}
            <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0]">
              <span className="section-label block">
                Demandas Originadas nesta Reunião ({drawerRecord.demands?.length ?? 0})
              </span>

              {(drawerRecord.demands?.length ?? 0) > 0 && (
                <div className="space-y-1.5">
                  {drawerRecord.demands.map((d) => (
                    <Link
                      key={d.id}
                      href={`/demandas?id=${d.id}`}
                      className="p-2.5 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-slate-900 truncate">{d.title}</span>
                      <span className="shrink-0 text-[11px] text-brand-700 font-semibold inline-flex items-center gap-1">
                        Abrir <ArrowUpRight className="w-3 h-3" />
                      </span>
                    </Link>
                  ))}
                </div>
              )}

              <div className="p-3 rounded-xl bg-[#FAFAFA] border border-[#E2E8F0] space-y-2 text-xs">
                <span className="font-semibold text-slate-800 block">
                  + Adicionar Demanda a partir desta Reunião
                </span>
                <input
                  value={newDemTitle}
                  onChange={(e) => setNewDemTitle(e.target.value)}
                  placeholder={drawerRecord.pauta || 'Título do pleito / ofício específico…'}
                  className="input text-xs py-1.5"
                />
                <div className="flex items-center gap-2">
                  <select
                    value={newDemType}
                    onChange={(e) => setNewDemType(e.target.value)}
                    className="input text-xs py-1.5 flex-1"
                  >
                    <option value="pedido_emenda">Pedido de Emenda</option>
                    <option value="apoio_lei">Apoio a PL / PEC</option>
                    <option value="audiencia_agenda">Audiência / Agenda</option>
                    <option value="oficio_indicacao">Ofício / Ministério</option>
                  </select>
                  <select
                    value={newDemUrgency}
                    onChange={(e) => setNewDemUrgency(e.target.value)}
                    className="input text-xs py-1.5 w-28"
                  >
                    <option value="normal">Normal</option>
                    <option value="alta">Alta</option>
                    <option value="urgente">Urgente</option>
                  </select>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleAddDemandToPresence(drawerRecord.id, newDemTitle)}
                    className="btn-primary text-xs py-1.5 px-3 shrink-0"
                  >
                    Adicionar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <PresenceForm
          contacts={contacts}
          municipalities={municipalities}
          stakeholders={stakeholders}
          initial={editingRecord}
          defaultMunicipalityIbge={munFilter || undefined}
          onClose={(saved) => {
            if (saved) router.refresh();
            setShowForm(false);
            setEditingRecord(null);
          }}
        />
      )}
    </div>
  );
}
