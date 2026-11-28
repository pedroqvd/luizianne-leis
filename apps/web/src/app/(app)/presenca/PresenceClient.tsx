'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  deletePresenceRecord,
  createDemandFromPresence,
  importPresenceSpreadsheetAction,
} from '@/app/(app)/actions/presenca';
import { PresenceForm, type DirectoryContact } from './PresenceForm';
import { parseCabinetAttendanceFile, type ParsedSheetMeeting } from './xlsx-sheet-parser';
import {
  MapPin,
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
  Building2,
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
  date: string;
  date_is_approx?: boolean;
  type: string;
  title: string | null;
  pauta: string | null;
  encaminhamento: string | null;
  attended_by: string[] | null;
  attendees_count: number;
  sector: string | null;
  notes: string | null;
  photo_url: string | null;
  municipality_name?: string | null;
  municipality_ibge?: string | null;
  stakeholder_name?: string | null;
  stakeholder_type?: string | null;
  attendees: AttendeeRowView[];
  demands: LinkedDemandStub[];
}

interface MunicipalityOpt {
  id: number;
  ibge_code: string;
  name: string;
}

interface Props {
  records: PresenceRecordView[];
  contacts: DirectoryContact[];
  municipalities: MunicipalityOpt[];
  initialTab?: string;
  initialQuery?: string;
}

const LOCATION_LABELS: Record<string, string> = {
  brasilia: 'Gabinete Brasília',
  fortaleza: 'Escritório Fortaleza',
  interior: 'Interior CE',
  ceara: 'Ceará',
  outro: 'Outro',
};

const SECTOR_LABELS: Record<string, string> = {
  saude: 'Saúde',
  educacao: 'Educação',
  cultura: 'Cultura',
  direitos_humanos: 'Direitos Humanos',
  mulheres_juventude: 'Mulheres & Juventude',
  agricultura_recursos_hidricos: 'Agricultura & Hídricos',
  infraestrutura: 'Infraestrutura / Cidades',
};

function fmtDateShort(iso: string, approx?: boolean) {
  if (!iso) return '—';
  if (approx) {
    const [y, m] = iso.split('-');
    const months = [
      'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
      'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
    ];
    return `${months[Math.max(0, Number(m) - 1)]}/${y} (s/ dia)`;
  }
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function waHref(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.startsWith('55') ? digits : `55${digits.slice(0, 11)}`;
  return `https://wa.me/${full}`;
}

export function PresenceClient({
  records: initialRecords,
  contacts,
  municipalities,
  initialTab,
  initialQuery,
}: Props) {
  const router = useRouter();
  const [records, setRecords] = useState<PresenceRecordView[]>(initialRecords);
  const [activeTab, setActiveTab] = useState<'livro' | 'visitantes' | 'folha'>(
    initialTab === 'visitantes' ? 'visitantes' : initialTab === 'folha' ? 'folha' : 'livro',
  );
  const [search, setSearch] = useState(initialQuery ?? '');
  const [yearFilter, setYearFilter] = useState<'todos' | '2026' | '2025'>('todos');
  const [advisorFilter, setAdvisorFilter] = useState<string>('todos');
  const [demandFilter, setDemandFilter] = useState<'todas' | 'com_demanda' | 'sem_demanda'>('todas');
  const [onlyRecurring, setOnlyRecurring] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [sheetHeaderCasa, setSheetHeaderCasa] = useState<'senado' | 'camara'>('senado');
  const [parsedPreview, setParsedPreview] = useState<{
    fileName: string;
    meetings: ParsedSheetMeeting[];
    skippedCalls: number;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const totalAttendeeSignIns = useMemo(
    () => records.reduce((acc, r) => acc + Math.max(r.attendees?.length || r.attendees_count || 1, 1), 0),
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
      if (yearFilter !== 'todos' && !r.date.startsWith(yearFilter)) return false;
      if (advisorFilter !== 'todos') {
        const advs = r.attended_by ?? [];
        if (!advs.some((a) => a.toLowerCase().includes(advisorFilter.toLowerCase()))) return false;
      }
      if (demandFilter === 'com_demanda' && (!r.demands || r.demands.length === 0)) return false;
      if (demandFilter === 'sem_demanda' && r.demands && r.demands.length > 0) return false;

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
          a.email,
        ]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [records, search, yearFilter, advisorFilter, demandFilter]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (onlyRecurring && c.visits_count < 2) return false;
      if (!q) return true;
      const hay = [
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
        .toLowerCase();
      return hay.includes(q);
    });
  }, [contacts, search, onlyRecurring]);

  function handleDelete(id: number) {
    if (!confirm('Remover esta reunião e suas assinaturas vinculadas?')) return;
    setErrorMsg(null);
    startTransition(async () => {
      try {
        await deletePresenceRecord(id);
        setRecords((rs) => rs.filter((x) => x.id !== id));
      } catch (e: any) {
        setErrorMsg(e.message ?? 'Erro ao remover registro.');
      }
    });
  }

  function handleQuickCreateDemand(presenceId: number) {
    setErrorMsg(null);
    startTransition(async () => {
      try {
        const dem = await createDemandFromPresence(presenceId);
        setRecords((rs) =>
          rs.map((r) =>
            r.id === presenceId
              ? {
                  ...r,
                  demands: [
                    ...(r.demands ?? []),
                    {
                      id: dem.id,
                      presence_id: presenceId,
                      title: dem.title,
                      status: dem.status,
                      demand_type: dem.demand_type,
                      protocol_number: dem.protocol_number,
                    },
                  ],
                }
              : r,
          ),
        );
        setFeedback('Demanda criada e vinculada a esta reunião com sucesso!');
      } catch (e: any) {
        setErrorMsg(e.message ?? 'Não foi possível criar a demanda.');
      }
    });
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setFeedback(null);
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
    setErrorMsg(null);
    startTransition(async () => {
      try {
        const res = await importPresenceSpreadsheetAction(parsedPreview.meetings);
        setFeedback(
          `Importação concluída: ${res.importedMeetings} reuniões e ${res.importedAttendees} assinaturas gravadas!`,
        );
        setParsedPreview(null);
        router.refresh();
      } catch (err: any) {
        setErrorMsg(err.message ?? 'Falha ao importar planilha.');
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
      : 'Câmara dos Deputados | Anexo IV - Gabinete 713 | CEP 70160-900 - Brasília/DF | Tels (61) 3215-5713/3713';

    const emptyRowsHtml = Array.from({ length: 8 })
      .map(
        () => `
        <tr>
          <td style="height:38px"></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>`,
      )
      .join('');

    w.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Folha Oficial de Presença — ${subTitle}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; }
    body { margin: 0; padding: 8px; }
    .hdr { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .hdr-title { font-size: 16px; font-weight: 800; letter-spacing: 0.02em; }
    .hdr-sub { font-size: 12px; color: #334155; margin-top: 2px; }
    .meta-grid { display: grid; grid-template-columns: 160px 210px 1fr; gap: 10px; margin-bottom: 8px; font-size: 11px; }
    .box-line { border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 8px; }
    .lbl { font-weight: 700; text-transform: uppercase; font-size: 10px; color: #475569; display: block; margin-bottom: 3px; }
    .checks { display: flex; flex-wrap: wrap; gap: 10px; font-size: 11px; margin-top: 2px; }
    .pauta-box { border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 8px; margin-bottom: 8px; min-height: 44px; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th { background: #f1f5f9; border: 1px solid #334155; padding: 7px 6px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.03em; text-align: left; }
    td { border: 1px solid #64748b; padding: 5px 6px; font-size: 11px; }
    .ftr { margin-top: 10px; padding-top: 6px; border-top: 1px solid #cbd5e1; text-align: center; font-size: 10px; color: #475569; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <div class="hdr-title">${casaTitle}</div>
      <div class="hdr-sub">${subTitle}</div>
    </div>
    <div style="text-align:right;font-size:11px">
      <strong>LISTA DE PRESENÇA OFICIAL — ATENDIMENTO PRESENCIAL</strong><br/>
      <span style="color:#64748b">Registro interno vinculado à Plataforma do Gabinete</span>
    </div>
  </div>

  <div class="meta-grid">
    <div class="box-line">
      <span class="lbl">Data e Hora</span>
      ____ / ____ / 202___ &nbsp; ___:___
    </div>
    <div class="box-line">
      <span class="lbl">Tipo Principal da Pauta</span>
      <div class="checks">
        <span>☐ Emenda</span>
        <span>☐ PL/PEC</span>
        <span>☐ Agenda</span>
        <span>☐ Outro</span>
      </div>
    </div>
    <div class="box-line">
      <span class="lbl">Atendido no Gabinete por</span>
      <div class="checks">
        <span>☐ Senadora</span>
        <span>☐ Marinete</span>
        <span>☐ Afonso</span>
        <span>☐ Karla</span>
        <span>☐ Nágela</span>
        <span>☐ Outro: ____________</span>
      </div>
    </div>
  </div>

  <div class="pauta-box">
    <span class="lbl">Pauta / Assunto da Reunião:</span>
  </div>
  <div class="pauta-box">
    <span class="lbl">Encaminhamentos do Gabinete:</span>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:24%">Nome Completo</th>
        <th style="width:20%">Órgão / Entidade</th>
        <th style="width:14%">Cargo / Função</th>
        <th style="width:14%">WhatsApp (c/ DDD)</th>
        <th style="width:13%">Município / UF</th>
        <th style="width:15%">@Instagram ou E-mail</th>
      </tr>
    </thead>
    <tbody>
      ${emptyRowsHtml}
    </tbody>
  </table>

  <div class="ftr">${footerText}</div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    w.document.close();
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="page-title">Livro de Presença & Recepção do Gabinete</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Fluxo contínuo da Folha de Presença física para o histórico de indivíduos, municípios e demandas reais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('folha')}
            className="btn-secondary text-xs py-2"
          >
            <Printer className="w-3.5 h-3.5" /> Folha A4 / Importar .XLSX
          </button>
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="btn-primary text-xs py-2"
          >
            <Plus className="w-3.5 h-3.5" /> + Lançar Folha de Presença
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {feedback}
          </span>
          <button onClick={() => setFeedback(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-xl px-4 py-2.5">
          {errorMsg}
        </div>
      )}

      {/* KPIs Reais do Livro de Presença */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="stat-card">
          <p className="section-label">Reuniões Presenciais</p>
          <p className="text-2xl font-bold text-slate-900 tabular mt-1">{records.length}</p>
          <p className="text-xs text-slate-500 mt-0.5">atendimentos 2025–2026 (s/ ligações)</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Presentes Assinados</p>
          <p className="text-2xl font-bold text-slate-900 tabular mt-1">{totalAttendeeSignIns}</p>
          <p className="text-xs text-slate-500 mt-0.5">{contacts.length} indivíduos únicos</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Visitantes Recorrentes</p>
          <p className="text-2xl font-bold text-amber-600 tabular mt-1">{recurringContactsCount}</p>
          <p className="text-xs text-slate-500 mt-0.5">pessoas que vieram 2× ou mais</p>
        </div>
        <div className="stat-card">
          <p className="section-label">Demandas Geradas</p>
          <p className="text-2xl font-bold text-brand-600 tabular mt-1">{totalLinkedDemands}</p>
          <p className="text-xs text-slate-500 mt-0.5">vinculadas direto às reuniões</p>
        </div>
      </div>

      {/* Sub-navegação + Busca Rápida */}
      <div className="card-surface p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('livro')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeTab === 'livro'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Livro de Reuniões ({records.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('visitantes')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeTab === 'visitantes'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Diretório de Indivíduos ({contacts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('folha')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeTab === 'folha'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            Folha Oficial & Importar .XLSX
          </button>
        </div>

        {activeTab !== 'folha' && (
          <div className="relative min-w-[260px] sm:w-80">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar pessoa, telefone, órgão, cidade, pauta…"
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
        )}
      </div>

      {/* ABA 1: LIVRO DE REUNIÕES (Espelho fiel da Folha de Presença sem mesclagens quebradas) */}
      {activeTab === 'livro' && (
        <div className="space-y-4">
          {/* Filtros rápidos */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['todos', '2026', '2025'] as const).map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setYearFilter(yr)}
                  className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                    yearFilter === yr
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-[#E2E8F0] hover:bg-slate-50'
                  }`}
                >
                  {yr === 'todos' ? 'Todos os anos' : yr}
                </button>
              ))}

              <span className="h-3.5 w-px bg-slate-200 mx-1" />

              {['todos', 'Senadora', 'Marinete', 'Afonso', 'Karla', 'Nágela'].map((adv) => (
                <button
                  key={adv}
                  type="button"
                  onClick={() => setAdvisorFilter(adv)}
                  className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                    advisorFilter === adv
                      ? 'bg-brand-600 text-white border-brand-600'
                      : 'bg-white text-slate-600 border-[#E2E8F0] hover:bg-slate-50'
                  }`}
                >
                  {adv === 'todos' ? 'Toda equipe' : adv}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  ['todas', 'Todas'],
                  ['com_demanda', 'Com Demanda'],
                  ['sem_demanda', 'Cortesia / S/ Demanda'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDemandFilter(k)}
                  className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                    demandFilter === k
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-[#E2E8F0] hover:bg-slate-50'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {filteredRecords.length === 0 ? (
            <div className="card-surface py-14 text-center text-sm text-slate-400">
              Nenhuma reunião encontrada para os filtros selecionados.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRecords.map((r) => {
                const hasDemand = (r.demands?.length ?? 0) > 0;
                return (
                  <div key={r.id} className="card-surface overflow-hidden">
                    {/* Faixa superior da reunião */}
                    <div className="px-4 py-2.5 bg-[#FAFAFA] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 tabular">
                          {fmtDateShort(r.date, r.date_is_approx)}
                        </span>
                        <span className="badge bg-white border-[#E2E8F0] text-slate-600 text-[11px]">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          {LOCATION_LABELS[r.location] ?? r.location}
                        </span>
                        {r.municipality_name && (
                          <Link
                            href={`/territorio?municipio=${r.municipality_ibge ?? ''}`}
                            className="badge bg-brand-50 border-brand-200 text-brand-700 text-[11px] hover:opacity-85"
                          >
                            {r.municipality_name} · CE
                          </Link>
                        )}
                        {r.stakeholder_name && (
                          <span className="badge bg-slate-100 text-slate-700 text-[11px]">
                            <Building2 className="w-3 h-3 text-slate-500" />
                            {r.stakeholder_name}
                          </span>
                        )}
                        {r.sector && (
                          <span className="text-[11px] text-slate-400">
                            {SECTOR_LABELS[r.sector] ?? r.sector}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {(r.attended_by ?? []).map((adv) => (
                          <span
                            key={adv}
                            className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-medium"
                          >
                            {adv}
                          </span>
                        ))}

                        {hasDemand ? (
                          <Link
                            href={`/demandas?id=${r.demands[0].id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold hover:opacity-85"
                          >
                            <ClipboardList className="w-3 h-3" />
                            Demanda vinculada
                            {r.demands[0].protocol_number
                              ? ` (${r.demands[0].protocol_number})`
                              : ''}
                            <ArrowUpRight className="w-3 h-3" />
                          </Link>
                        ) : (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => handleQuickCreateDemand(r.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white hover:bg-brand-50 text-slate-600 hover:text-brand-700 border border-[#E2E8F0] text-[11px] font-medium transition-colors"
                            title="Transformar esta pauta em uma Demanda ativa do gabinete"
                          >
                            <Sparkles className="w-3 h-3 text-brand-600" /> + Gerar Demanda
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => handleDelete(r.id)}
                          className="p-1 rounded text-slate-300 hover:text-brand-600"
                          title="Excluir registro"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Pauta + Encaminhamento */}
                    {(r.pauta || r.encaminhamento) && (
                      <div className="px-4 py-2.5 border-b border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Pauta
                          </span>
                          <p className="text-slate-900 font-medium mt-0.5">
                            {r.pauta || 'Atendimento institucional sem pauta especificada'}
                          </p>
                        </div>
                        {r.encaminhamento && (
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                              Encaminhamento
                            </span>
                            <p className="text-slate-700 mt-0.5">{r.encaminhamento}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Tabela enxuta dos Indivíduos que assinaram esta Folha */}
                    {(r.attendees?.length ?? 0) > 0 && (
                      <div className="overflow-x-auto">
                        <table className="table-dense text-xs">
                          <tbody>
                            {r.attendees.map((a) => {
                              const wa = waHref(a.phone);
                              return (
                                <tr key={a.id}>
                                  <td className="py-2 font-medium text-slate-900">
                                    <div className="flex items-center gap-1.5">
                                      <span>{a.attendee_name}</span>
                                      {(a.visits_count ?? 0) >= 2 && (
                                        <span
                                          title={`Este indivíduo já esteve ${a.visits_count} vezes no gabinete`}
                                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold tabular"
                                        >
                                          <Repeat className="w-2.5 h-2.5" /> {a.visits_count}×
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2 text-slate-600">
                                    {[a.organization_name, a.role_title]
                                      .filter(Boolean)
                                      .join(' · ') || '—'}
                                  </td>
                                  <td className="py-2 text-slate-500">
                                    {a.municipality_name
                                      ? `${a.municipality_name}/CE`
                                      : a.locality_raw || '—'}
                                  </td>
                                  <td className="py-2 tabular">
                                    {a.phone ? (
                                      wa ? (
                                        <a
                                          href={wa}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                                        >
                                          <Phone className="w-3 h-3" /> {a.phone}
                                        </a>
                                      ) : (
                                        a.phone
                                      )
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </td>
                                  <td className="py-2 text-slate-400 text-right">
                                    {a.social_handle
                                      ? a.social_handle.startsWith('@')
                                        ? a.social_handle
                                        : `@${a.social_handle}`
                                      : a.email || ''}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ABA 2: DIRETÓRIO DE INDIVÍDUOS / VISITANTES ÚNICOS */}
      {activeTab === 'visitantes' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <p className="text-slate-500">
              Exibindo <strong>{filteredContacts.length}</strong> de {contacts.length} indivíduos cadastrados nas listas de presença.
            </p>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyRecurring}
                onChange={(e) => setOnlyRecurring(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Apenas recorrentes (vieram 2× ou mais)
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
                    <th>WhatsApp / Contato</th>
                    <th>Redes / E-mail</th>
                    <th className="text-center">Presenças</th>
                    <th className="text-right">Última Visita</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredContacts.map((c) => {
                    const wa = waHref(c.phone);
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
                            className={`inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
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

      {/* ABA 3: FOLHA OFICIAL (SENADO) + IMPORTADOR DE PLANILHAS .XLSX */}
      {activeTab === 'folha' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Card 1: Nova Folha Oficial Impressa */}
          <div className="card-surface p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="badge bg-brand-50 text-brand-700 border-brand-200 text-[11px] mb-1.5">
                  Recepção Presencial
                </span>
                <h2 className="text-base font-bold text-slate-900">
                  Folha Oficial de Presença A4 (Aperfeiçoada)
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Mantém exatamente o hábito atual de assinatura na mesa, mas corrige os pontos que geravam erros na digitação: separa <strong>Quem Atendeu</strong> do <strong>Encaminhamento</strong>, classifica o <strong>Tipo da Pauta</strong> e explicita <strong>WhatsApp (DDD)</strong>, <strong>Município/UF</strong> e <strong>@Instagram/E-mail</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0] text-xs">
              <span className="font-medium text-slate-600">Timbre da Folha:</span>
              <button
                type="button"
                onClick={() => setSheetHeaderCasa('senado')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  sheetHeaderCasa === 'senado'
                    ? 'bg-brand-600 text-white'
                    : 'bg-white text-slate-600 border border-[#E2E8F0]'
                }`}
              >
                Senado Federal (2027–2035)
              </button>
              <button
                type="button"
                onClick={() => setSheetHeaderCasa('camara')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  sheetHeaderCasa === 'camara'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-[#E2E8F0]'
                }`}
              >
                Câmara — Gab. 713 (Transição)
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrintOfficialSheet}
              className="btn-primary w-full justify-center text-xs"
            >
              <Printer className="w-4 h-4" /> Gerar e Imprimir Folha Oficial A4
            </button>
          </div>

          {/* Card 2: Importador de Planilhas Excel (.xlsx / .csv) */}
          <div className="card-surface p-5 space-y-4">
            <div>
              <span className="badge bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px] mb-1.5">
                Compatível com a Planilha Atual
              </span>
              <h2 className="text-base font-bold text-slate-900">
                Importar Planilha de Presença (.xlsx ou .csv)
              </h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Tem planilhas anteriores (2023, 2024 ou do escritório no Ceará) no modelo atual (<code>DATA | PAUTA | ENCAMINHAMENTO | NOME | ÓRGÃO | CARGO | TELEFONE | LOCALIDADE | REDES SOCIAIS</code>)? Envie aqui: o sistema desfaz células mescladas, ignora ligações e unifica contatos automaticamente.
              </p>
            </div>

            <label className="flex flex-col items-center justify-center border-2 border-dashed border-[#E2E8F0] hover:border-brand-400 rounded-xl p-6 bg-[#FAFAFA] cursor-pointer transition-colors text-center">
              <Upload className="w-6 h-6 text-slate-400 mb-2" />
              <span className="text-xs font-semibold text-slate-800">
                Clique para selecionar planilha .xlsx ou .csv
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5">
                As planilhas de 2025 e 2026 enviadas já estão 100% gravadas no sistema!
              </span>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={handleFileSelected}
                className="hidden"
              />
            </label>

            {parsedPreview && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <strong className="text-emerald-900">{parsedPreview.fileName}</strong>
                  <button
                    type="button"
                    onClick={() => setParsedPreview(null)}
                    className="text-emerald-700 hover:text-emerald-900"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-emerald-800">
                  Encontradas <strong>{parsedPreview.meetings.length} reuniões presenciais</strong> e{' '}
                  <strong>
                    {parsedPreview.meetings.reduce((a, m) => a + m.attendees.length, 0)} presentes
                  </strong>
                  {parsedPreview.skippedCalls > 0
                    ? ` (${parsedPreview.skippedCalls} ligações ignoradas automaticamente)`
                    : ''}
                  .
                </p>
                <button
                  type="button"
                  disabled={pending}
                  onClick={handleConfirmImport}
                  className="btn-primary w-full justify-center text-xs"
                >
                  {pending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Gravando reuniões…
                    </>
                  ) : (
                    'Confirmar e Gravar Reuniões no Sistema'
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {showForm && (
        <PresenceForm
          contacts={contacts}
          municipalities={municipalities}
          onClose={(created) => {
            if (created) router.refresh();
            setShowForm(false);
          }}
        />
      )}
    </div>
  );
}
