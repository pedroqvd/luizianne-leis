'use client';

import { useState, useTransition, useDeferredValue } from 'react';
import Link from 'next/link';
import {
  deleteDemanda,
  updateDemanda,
  addDemandUpdateAction,
  uploadDemandAttachmentAction,
  type DemandaInput,
} from '@/app/(app)/actions/demandas';
import { aprovarDemandaParaEmenda } from '@/app/(app)/actions/emendas';
import {
  DemandaModal,
  STATUSES,
  IMPORTANCE_LEVELS,
  ADVISOR_NAMES,
} from './DemandaModal';
import { formatCompactBRL } from '@/lib/utils';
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
  Download,
  FileText,
  Send,
  Paperclip,
  Lock,
  ExternalLink,
  MessageCircle,
  Sparkles,
} from 'lucide-react';

interface Member {
  id: string;
  name: string | null;
  email: string;
}

interface DemandUpdateRow {
  id: number;
  demand_id: number;
  author_name: string;
  body: string;
  is_confidential: boolean;
  attachment_url?: string | null;
  created_at: string;
}

interface MatchedEdital {
  id: number;
  titulo: string;
  ministerio: string;
  data_encerramento?: string | null;
  match_score?: number | null;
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
  estimated_value?: number | string | null;
  target_ministry?: string | null;
  protocol_number?: string | null;
  presence_id?: number | null;
  presence_date?: string | null;
  presence_advisors?: string[];
  municipality_id?: number | null;
  municipality_name?: string | null;
  municipality_ibge?: string | null;
  stakeholder_id?: number | null;
  stakeholder_name?: string | null;
  stakeholder_type?: string | null;
  stakeholder_meetings?: number;
  stakeholder_demands?: number;
  emenda_id?: number | null;
  proposition_id?: number | null;
  senado_materia_id?: number | null;
  assignee_label?: string | null;
  assigned_to: string | null;
  due_date: string | null;
  notes: string | null;
  confidential_notes?: string | null;
  attachment_urls?: string[] | null;
  created_at: string;
  assignee?: { name: string | null } | null;
  updates?: DemandUpdateRow[];
  matched_editais?: MatchedEdital[];
}

interface Props {
  demands: Demand[];
  members: Member[];
  municipalities: Array<{ id: number; ibge_code: string; name: string }>;
  stakeholders: Array<{
    id: number;
    name: string;
    short_name?: string | null;
    type: string;
    municipality_ibge?: string | null;
  }>;
  emendasOptions: Array<{
    id: number;
    ano: number;
    codigo_emenda: string | null;
    numero_emenda: string | null;
    municipio: string | null;
    valor_dotacao: string | number | null;
    valor_pago: string | number | null;
  }>;
  senadoOptions: Array<{
    id: number;
    identificacao: string;
    ementa?: string | null;
    situacao_atual?: string | null;
  }>;
  camaraOptions: Array<{
    id: number;
    type: string;
    number: number;
    year: number;
    status?: string | null;
  }>;
  initialSector?: string;
  initialType?: string;
  initialMunicipioIbge?: string;
  highlightId?: number;
}

const DEMAND_TYPE_LABELS: Record<string, { label: string; color: string }> = {
  pedido_emenda: {
    label: 'Emenda',
    color: 'bg-brand-50 text-brand-700 border-brand-200',
  },
  apoio_lei: {
    label: 'PL / PEC',
    color: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  audiencia_agenda: {
    label: 'Agenda',
    color: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  oficio_indicacao: {
    label: 'Ofício',
    color: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  edital_ministerio: {
    label: 'Edital',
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
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function fmtDateTimeBR(iso?: string | null) {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return fmtDateBR(iso);
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function cleanWhatsAppUrl(phone: string | null | undefined, demandTitle: string) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  const msg = `Olá! Aqui é do Gabinete da Senadora Luizianne Lins (REDE-CE), sobre a demanda "${demandTitle}".`;
  return `https://wa.me/${full}?text=${encodeURIComponent(msg)}`;
}

function escapeHtml(str?: string | null) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isPendingFollowup(d: Demand, todayIso: string) {
  if (['resolvido', 'atendida', 'arquivado', 'arquivada'].includes(d.status)) return false;
  if (d.status === 'aguardando') return true;
  if ((d.urgency ?? d.priority) === 'urgente') return true;
  if (d.due_date && d.due_date.slice(0, 10) <= todayIso) return true;
  if (d.notes && /retorno|cobrar|aguardando|pendente/i.test(d.notes)) return true;
  return false;
}

export function DemandasClient({
  demands: initial,
  members,
  municipalities,
  stakeholders,
  emendasOptions,
  senadoOptions,
  camaraOptions,
  initialSector,
  initialType,
  initialMunicipioIbge,
  highlightId,
}: Props) {
  const [demands, setDemands] = useState(initial);
  const [statusFilter, setStatusFilter] = useState('todas');
  const [typeFilter, setTypeFilter] = useState(initialType ?? 'todos');
  const [sectorFilter, setSectorFilter] = useState(initialSector ?? 'todos');
  const [municipalityFilter, setMunicipalityFilter] = useState(initialMunicipioIbge ?? '');
  const [onlyPendingFollowup, setOnlyPendingFollowup] = useState(false);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<(DemandaInput & { id: number }) | null>(null);
  const [drawerId, setDrawerId] = useState<number | null>(highlightId ?? null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Form state dentro do Drawer (Linha do Tempo + Anexos)
  const [updateBody, setUpdateBody] = useState('');
  const [updateConfidential, setUpdateConfidential] = useState(false);
  const [updateAttachmentUrl, setUpdateAttachmentUrl] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [aprovandoEmenda, setAprovandoEmenda] = useState(false);
  const [aprovarMsg, setAprovarMsg] = useState<{ id: number; type: 'ok' | 'err'; text: string } | null>(null);

  async function handleAprovarParaEmenda(d: Demand) {
    setAprovandoEmenda(true);
    setAprovarMsg(null);
    try {
      const res = await aprovarDemandaParaEmenda(String(d.id));
      if (!res.ok) {
        setAprovarMsg({ id: d.id, type: 'err', text: res.error ?? 'Não foi possível aprovar a demanda para indicação.' });
        return;
      }
      const emendaId = res.emendaId ? Number(res.emendaId) : null;
      if (emendaId) {
        setDemands((ds) => ds.map((x) => (x.id === d.id ? { ...x, emenda_id: emendaId } : x)));
      }
      setAprovarMsg({ id: d.id, type: 'ok', text: 'Pré-indicação de emenda criada. Acompanhe na aba Emendas.' });
    } catch (err) {
      setAprovarMsg({
        id: d.id,
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao aprovar a demanda para indicação.',
      });
    } finally {
      setAprovandoEmenda(false);
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const drawerDemand = drawerId != null ? (demands.find((x) => x.id === drawerId) ?? null) : null;

  const advisorChoices = Array.from(
    new Set([
      ...ADVISOR_NAMES,
      ...members.map((m) => m.name).filter((n): n is string => Boolean(n)),
    ]),
  );

  const normalizedSearch = deferredSearch.trim().toLowerCase();
  const filtered = demands.filter((d) => {
    if (statusFilter !== 'todas' && d.status !== statusFilter) return false;
    if (typeFilter !== 'todos' && d.demand_type !== typeFilter) return false;
    if (sectorFilter !== 'todos' && d.sector !== sectorFilter) return false;
    if (municipalityFilter && d.municipality_ibge !== municipalityFilter) return false;
    if (onlyPendingFollowup && !isPendingFollowup(d, todayIso)) return false;
    if (!normalizedSearch) return true;
    const hay = [
      d.title,
      d.requester_name,
      d.stakeholder_name,
      d.municipality_name,
      d.protocol_number,
      d.target_ministry,
      d.assignee_label,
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
      urgency: d.urgency ?? d.priority,
      importance: d.importance ?? 'media',
      estimated_value: d.estimated_value != null ? Number(d.estimated_value) : null,
      target_ministry: d.target_ministry ?? null,
      protocol_number: d.protocol_number ?? null,
      stakeholder_id: d.stakeholder_id ?? null,
      municipality_ibge: d.municipality_ibge ?? null,
      emenda_id: d.emenda_id ?? null,
      proposition_id: d.proposition_id ?? null,
      senado_materia_id: d.senado_materia_id ?? null,
      assignee_label: d.assignee_label ?? d.assignee?.name ?? null,
      assigned_to: d.assigned_to,
      due_date: d.due_date,
      notes: d.notes ?? undefined,
      confidential_notes: d.confidential_notes ?? null,
    });
    setShowModal(true);
  }

  function handleInlinePatch(id: number, patch: Partial<DemandaInput>, extraLocal?: Partial<Demand>) {
    setErrorMsg(null);
    setDemands((ds) =>
      ds.map((d) => (d.id === id ? { ...d, ...(patch as any), ...(extraLocal ?? {}) } : d)),
    );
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
        if (drawerId === id) setDrawerId(null);
      } catch (e: any) {
        setErrorMsg(e?.message ?? 'Erro ao excluir demanda.');
      }
    });
  }

  async function handleUploadFile(file: File, target: 'drawer_attachment' | 'dispatch') {
    setUploadingFile(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const url = await uploadDemandAttachmentAction(fd);
      if (target === 'dispatch') {
        setUpdateAttachmentUrl(url);
      } else if (drawerDemand) {
        const nextUrls = [...(drawerDemand.attachment_urls ?? []), url];
        handleInlinePatch(drawerDemand.id, { attachment_urls: nextUrls }, { attachment_urls: nextUrls });
      }
    } catch (e: any) {
      setErrorMsg(e?.message ?? 'Falha ao enviar arquivo.');
    } finally {
      setUploadingFile(false);
    }
  }

  function handleAddDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!drawerDemand || !updateBody.trim()) return;
    const currentId = drawerDemand.id;
    const bodyText = updateBody.trim();
    const isConf = updateConfidential;
    const attUrl = updateAttachmentUrl;

    startTransition(async () => {
      try {
        const created = await addDemandUpdateAction(currentId, {
          body: bodyText,
          is_confidential: isConf,
          attachment_url: attUrl,
        });
        setDemands((ds) =>
          ds.map((d) =>
            d.id === currentId
              ? {
                  ...d,
                  notes: isConf ? d.notes : bodyText,
                  updates: [created, ...(d.updates ?? [])],
                }
              : d,
          ),
        );
        setUpdateBody('');
        setUpdateConfidential(false);
        setUpdateAttachmentUrl(null);
      } catch (err: any) {
        setErrorMsg(err?.message ?? 'Erro ao registrar despacho.');
      }
    });
  }

  function exportCsv() {
    const header = [
      'ID',
      'Data',
      'Pauta',
      'Tipo',
      'Setor',
      'Solicitante',
      'Contato',
      'Município',
      'Urgência',
      'Importância',
      'Status',
      'Responsável',
      'Prazo',
      'Valor (R$)',
      'Ministério',
      'Protocolo',
      'Último Despacho',
    ];
    const rows = filtered.map((d) => [
      d.id,
      fmtDateBR(d.created_at),
      d.title,
      DEMAND_TYPE_LABELS[d.demand_type ?? '']?.label ?? d.demand_type ?? '',
      SECTOR_LABELS[d.sector ?? ''] ?? d.category,
      d.stakeholder_name ?? d.requester_name ?? '',
      d.requester_contact ?? '',
      d.municipality_name ?? 'Nacional / DF',
      d.urgency ?? d.priority,
      d.importance ?? 'media',
      d.status,
      d.assignee_label ?? d.assignee?.name ?? '',
      fmtDateBR(d.due_date),
      d.estimated_value ?? '',
      d.target_ministry ?? '',
      d.protocol_number ?? '',
      d.notes ?? '',
    ]);
    const csv =
      '\uFEFF' +
      [header, ...rows]
        .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(';'))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `demandas-gabinete-${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // S4: Gerador de Minuta de Ofício Timbrada (Senado Federal) em 1 clique
  function openOficioPrint(d: Demand) {
    const year = new Date().getFullYear();
    const dateExtended = new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    const numOficio = d.protocol_number || `OFÍCIO Nº ___/${year} — GSLL`;
    const dest = d.target_ministry || 'Ao Ministério / Órgão Competente';
    const entity = d.stakeholder_name || d.requester_name || 'entidade solicitante';
    const cityTxt = d.municipality_name ? `no município de ${d.municipality_name}/CE` : 'no Estado do Ceará';
    const valTxt =
      d.estimated_value && Number(d.estimated_value) > 0
        ? ` no valor estimado de ${Number(d.estimated_value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
        : '';

    const win = window.open('', '_blank', 'width=860,height=920');
    if (!win) return;
    win.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(numOficio)} — ${escapeHtml(d.title)}</title>
<style>
  @page { size: A4; margin: 22mm 22mm 20mm 22mm; }
  body { font-family: "Times New Roman", Georgia, serif; color: #0f172a; line-height: 1.65; font-size: 12pt; max-width: 720px; margin: 24px auto; padding: 0 16px; }
  .toolbar { display: flex; gap: 10px; justify-content: flex-end; margin-bottom: 20px; padding-bottom: 12px; border-bottom: 1px solid #e2e8f0; font-family: system-ui, sans-serif; }
  .btn { padding: 8px 14px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; font-size: 12px; font-weight: 600; cursor: pointer; }
  .btn-primary { background: #dc2626; color: #fff; border-color: #dc2626; }
  .header { text-align: center; border-bottom: 1.5px solid #0f172a; padding-bottom: 12px; margin-bottom: 28px; }
  .header h1 { font-size: 13pt; letter-spacing: 0.12em; margin: 0; font-weight: 700; }
  .header p { font-size: 10.5pt; margin: 3px 0 0; color: #334155; }
  .meta { display: flex; justify-content: space-between; margin-bottom: 24px; font-size: 11.5pt; }
  .dest { margin-bottom: 22px; }
  .subject { font-weight: 700; margin-bottom: 20px; }
  p.body-p { text-align: justify; text-indent: 2em; margin: 0 0 14px; }
  .sig { margin-top: 56px; text-align: center; }
  .sig-line { width: 280px; border-top: 1px solid #0f172a; margin: 0 auto 6px; }
  .footer { margin-top: 48px; border-top: 1px solid #cbd5e1; padding-top: 8px; font-size: 9pt; text-align: center; color: #475569; }
  @media print { .toolbar { display: none; } body { margin: 0; padding: 0; max-width: none; } }
</style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.close()">Fechar</button>
    <button class="btn btn-primary" onclick="window.print()">Imprimir / Salvar PDF (A4)</button>
  </div>
  <div class="header">
    <h1>SENADO FEDERAL</h1>
    <p>Gabinete da Senadora Luizianne Lins (REDE/CE)</p>
  </div>
  <div class="meta">
    <div><strong>${escapeHtml(numOficio)}</strong></div>
    <div>Brasília/DF, ${escapeHtml(dateExtended)}.</div>
  </div>
  <div class="dest">
    A Sua Excelência o(a) Senhor(a) Titular —<br/>
    <strong>${escapeHtml(dest)}</strong><br/>
    Esplanada dos Ministérios — Brasília/DF
  </div>
  <div class="subject">
    Assunto: Solicitação de providências e atenção institucional — ${escapeHtml(d.title)}.
  </div>
  <p class="body-p">Senhor(a) Ministro(a),</p>
  <p class="body-p">
    Cumprimentando-o(a) cordialmente, dirijo-me a Vossa Excelência para encaminhar e reforçar pleito apresentado ao nosso Gabinete Parlamentar por <strong>${escapeHtml(entity)}</strong>, referente a <strong>${escapeHtml(d.title)}</strong>, ${escapeHtml(cityTxt)}${escapeHtml(valTxt)}.
  </p>
  ${
    d.description
      ? `<p class="body-p">${escapeHtml(d.description)}</p>`
      : ''
  }
  <p class="body-p">
    Trata-se de demanda de relevante impacto social e territorial para a população cearense, razão pela qual solicito a especial atenção técnica deste órgão quanto à análise de viabilidade, celeridade na tramitação e eventual atendimento da referida solicitação.
  </p>
  <p class="body-p">
    Certa de contar com a sensibilidade institucional de Vossa Excelência, renovo votos de elevada estima e consideração, colocando este Gabinete à disposição para informações complementares.
  </p>
  <div class="sig">
    <div class="sig-line"></div>
    <strong>Senadora LUIZIANNE LINS</strong><br/>
    Senadora da República — REDE/CE
  </div>
  <div class="footer">
    Senado Federal · Anexo II · Brasília/DF · Escritório Político em Fortaleza/CE · Demanda Interna #${d.id}
  </div>
</body>
</html>`);
    win.document.close();
  }

  const emendaCount = demands.filter((d) => d.demand_type === 'pedido_emenda').length;
  const pendingFollowupCount = demands.filter((d) => isPendingFollowup(d, todayIso)).length;
  const openCount = demands.filter(
    (d) => !['resolvido', 'atendida', 'arquivado', 'arquivada'].includes(d.status),
  ).length;
  const matchedEditalDemandsCount = demands.filter(
    (d) => (d.matched_editais?.length ?? 0) > 0,
  ).length;

  const activeMunName = municipalityFilter
    ? municipalities.find((m) => m.ibge_code === municipalityFilter)?.name
    : null;

  return (
    <div className="space-y-4 animate-fade-in-up">
      {/* Header minimalista */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <h1 className="page-title">Demandas</h1>
          {activeMunName && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-50 text-brand-700 border border-brand-200 text-xs font-semibold">
              {activeMunName}
              <button
                type="button"
                onClick={() => setMunicipalityFilter('')}
                className="hover:text-brand-900"
                title="Limpar município"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="btn-secondary text-xs py-2 px-3"
            title="Exportar planilha filtrada"
          >
            <Download className="w-3.5 h-3.5" /> .CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setShowModal(true);
            }}
            className="btn-primary text-xs py-2"
          >
            <Plus className="w-3.5 h-3.5" /> Nova Demanda
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-xl px-4 py-2.5">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPIs enxutos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="stat-card py-3.5">
          <p className="section-label">Carteira</p>
          <p className="text-2xl font-bold text-slate-900 tabular mt-1">{demands.length}</p>
          <p className="text-xs text-slate-500 mt-0.5 tabular">{openCount} abertas</p>
        </div>
        <button
          type="button"
          onClick={() => setOnlyPendingFollowup((v) => !v)}
          className={`stat-card py-3.5 text-left transition-colors ${
            onlyPendingFollowup ? 'ring-2 ring-brand-500' : ''
          }`}
        >
          <p className="section-label">Retorno Pendente</p>
          <p className="text-2xl font-bold text-brand-600 tabular mt-1">{pendingFollowupCount}</p>
          <p className="text-xs text-slate-500 mt-0.5">urgentes ou prazo vencido</p>
        </button>
        <div className="stat-card py-3.5">
          <p className="section-label">Pedidos de Emenda</p>
          <p className="text-2xl font-bold text-slate-900 tabular mt-1">{emendaCount}</p>
          <p className="text-xs text-slate-500 mt-0.5">Bloco A + Bloco B</p>
        </div>
        <div className="stat-card py-3.5">
          <p className="section-label">Match Editais Abertos</p>
          <p className="text-2xl font-bold text-emerald-700 tabular mt-1">
            {matchedEditalDemandsCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">com edital federal ativo</p>
        </div>
      </div>

      {/* Barra de Filtros + Busca */}
      <div className="card-surface p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[
            { key: 'todos', label: 'Todas' },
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

          <button
            type="button"
            onClick={() => setOnlyPendingFollowup((v) => !v)}
            className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
              onlyPendingFollowup
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50'
            }`}
          >
            Retorno Pendente ({pendingFollowupCount})
          </button>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="todas">Status: Todos</option>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="todos">Setor: Todos</option>
            {Object.entries(SECTOR_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>

          <select
            value={municipalityFilter}
            onChange={(e) => setMunicipalityFilter(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto max-w-[170px]"
          >
            <option value="">Município: Todos</option>
            {municipalities.map((m) => (
              <option key={m.ibge_code} value={m.ibge_code}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="relative min-w-[230px] sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar..."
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

      {/* Datalist global para edição inline de assessor */}
      <datalist id="inline-advisors-list">
        {advisorChoices.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      {/* Planilha Executiva Densa com Edição Inline */}
      {filtered.length === 0 ? (
        <div className="card-surface py-14 text-center text-slate-400 text-xs">
          <ClipboardList className="w-7 h-7 mx-auto mb-2 opacity-30" />
          Nenhuma demanda encontrada.
        </div>
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense text-xs">
              <thead>
                <tr>
                  <th>Demanda / Pauta</th>
                  <th>Solicitante</th>
                  <th>Município / Setor</th>
                  <th>Urgência · Imp.</th>
                  <th>Status</th>
                  <th>Responsável · Prazo</th>
                  <th className="text-right">Valor (R$)</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const dtype =
                    DEMAND_TYPE_LABELS[d.demand_type ?? ''] ?? DEMAND_TYPE_LABELS.pedido_emenda;
                  const urgVal = d.urgency ?? d.priority ?? 'normal';
                  const impVal = d.importance ?? 'media';
                  const waHref = cleanWhatsAppUrl(d.requester_contact, d.title);
                  const matchedCount = d.matched_editais?.length ?? 0;

                  return (
                    <tr
                      key={d.id}
                      onClick={() => setDrawerId(d.id)}
                      className="cursor-pointer"
                    >
                      <td className="max-w-[280px]">
                        <div className="flex items-start gap-1.5">
                          <span className={`badge border text-[10px] shrink-0 mt-0.5 ${dtype.color}`}>
                            {dtype.label}
                          </span>
                          <span className="font-semibold text-slate-900 line-clamp-2">
                            {d.title}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {d.protocol_number && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-semibold">
                              {d.protocol_number}
                            </span>
                          )}
                          {d.presence_date && (
                            <span className="text-[10px] text-slate-500 tabular">
                              Pres. {fmtDateBR(d.presence_date)}
                            </span>
                          )}
                          {matchedCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                              <Sparkles className="w-2.5 h-2.5" /> {matchedCount} edital
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="max-w-[200px]">
                        <p className="font-medium text-slate-800 truncate">
                          {d.stakeholder_name ?? d.requester_name ?? '—'}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                          {d.stakeholder_type && (
                            <span className="text-[10px] px-1 py-0.2 rounded bg-slate-100 text-slate-600">
                              {d.stakeholder_type === 'prefeitura' ? 'Bloco A' : 'Bloco B'}
                            </span>
                          )}
                          {(d.stakeholder_meetings ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-amber-700 font-semibold tabular">
                              <Repeat className="w-2.5 h-2.5" /> {d.stakeholder_meetings}×
                            </span>
                          )}
                        </div>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        {d.municipality_name ? (
                          <Link
                            href={`/territorio?municipio=${d.municipality_ibge ?? ''}`}
                            className="font-semibold text-brand-700 hover:underline block truncate max-w-[140px]"
                          >
                            {d.municipality_name}
                          </Link>
                        ) : (
                          <span className="text-slate-400 block">Nacional / DF</span>
                        )}
                        <span className="text-[11px] text-slate-500">
                          {SECTOR_LABELS[d.sector ?? ''] ?? d.category}
                        </span>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col gap-1">
                          <select
                            value={urgVal}
                            onChange={(e) =>
                              handleInlinePatch(d.id, {
                                priority: e.target.value,
                                urgency: e.target.value,
                              })
                            }
                            className={`text-[11px] font-semibold rounded-md px-1.5 py-0.5 border bg-white cursor-pointer ${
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
                          <select
                            value={impVal}
                            onChange={(e) =>
                              handleInlinePatch(d.id, { importance: e.target.value })
                            }
                            className="text-[10px] rounded-md px-1.5 py-0.5 border border-[#E2E8F0] bg-white text-slate-500 cursor-pointer"
                          >
                            {IMPORTANCE_LEVELS.map((imp) => (
                              <option key={imp.value} value={imp.value}>
                                Imp: {imp.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <select
                          value={d.status}
                          onChange={(e) => handleInlinePatch(d.id, { status: e.target.value })}
                          className={`text-[11px] font-semibold rounded-md px-2 py-1 border bg-white cursor-pointer ${
                            d.status === 'resolvido' || d.status === 'atendida'
                              ? 'text-emerald-700 border-emerald-200 bg-emerald-50'
                              : d.status === 'aguardando'
                                ? 'text-amber-700 border-amber-200 bg-amber-50'
                                : d.status === 'em_andamento' || d.status === 'encaminhada'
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

                      <td onClick={(e) => e.stopPropagation()} className="min-w-[145px]">
                        <input
                          list="inline-advisors-list"
                          defaultValue={d.assignee_label ?? d.assignee?.name ?? ''}
                          placeholder="Responsável…"
                          onBlur={(e) => {
                            const next = e.target.value.trim();
                            if (next !== (d.assignee_label ?? d.assignee?.name ?? '')) {
                              handleInlinePatch(d.id, { assignee_label: next || null });
                            }
                          }}
                          className="w-full text-[11px] font-medium text-slate-800 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-brand-500 focus:outline-none py-0.5"
                        />
                        <input
                          type="date"
                          value={d.due_date ? d.due_date.slice(0, 10) : ''}
                          onChange={(e) =>
                            handleInlinePatch(d.id, { due_date: e.target.value || null })
                          }
                          className="w-full text-[10px] text-slate-500 bg-transparent focus:outline-none tabular mt-0.5"
                        />
                      </td>

                      <td onClick={(e) => e.stopPropagation()} className="text-right min-w-[105px]">
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          defaultValue={d.estimated_value != null ? Number(d.estimated_value) : ''}
                          placeholder="—"
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            const num = raw === '' ? null : Number(raw);
                            const prev =
                              d.estimated_value != null ? Number(d.estimated_value) : null;
                            if (num !== prev) {
                              handleInlinePatch(d.id, { estimated_value: num });
                            }
                          }}
                          className="w-24 text-right text-[11px] font-semibold tabular text-slate-800 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-brand-500 focus:outline-none py-0.5"
                        />
                        {d.estimated_value != null && Number(d.estimated_value) > 0 && (
                          <span className="block text-[10px] text-emerald-700 tabular">
                            {formatCompactBRL(d.estimated_value)}
                          </span>
                        )}
                      </td>

                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-0.5">
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50"
                              title="Chamar no WhatsApp"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => openOficioPrint(d)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
                            title="Gerar Minuta de Ofício (A4)"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(d)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
                            title="Editar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(d.id)}
                            disabled={pending}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"
                            title="Excluir"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* Slide-over Drawer Completo (Vínculos Reais + Match Editais S2 + Minuta S4 + Linha do Tempo) */}
      {drawerDemand && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
          onClick={() => setDrawerId(null)}
        >
          <div
            className="w-full max-w-xl bg-white h-full border-l border-[#E2E8F0] shadow-popover flex flex-col overflow-y-auto p-5 sm:p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
              <div>
                <span className="section-label">Demanda #{drawerDemand.id}</span>
                <h2 className="text-base font-bold text-slate-900 mt-1 leading-snug">
                  {drawerDemand.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawerId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Barra Rápida: WhatsApp + Minuta de Ofício (S4) + Editar */}
            <div className="flex flex-wrap items-center gap-2">
              {cleanWhatsAppUrl(drawerDemand.requester_contact, drawerDemand.title) && (
                <a
                  href={cleanWhatsAppUrl(drawerDemand.requester_contact, drawerDemand.title)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary text-xs py-1.5 px-3 text-emerald-700 border-emerald-200 bg-emerald-50 hover:bg-emerald-100"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => openOficioPrint(drawerDemand)}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                <FileText className="w-3.5 h-3.5" /> Gerar Minuta de Ofício
              </button>
              {drawerDemand.demand_type === 'pedido_emenda' &&
                (drawerDemand.emenda_id ? (
                  <Link
                    href="/emendas"
                    className="btn-secondary text-xs py-1.5 px-3 text-emerald-700 border-emerald-200 bg-emerald-50 hover:bg-emerald-100"
                  >
                    <DollarSign className="w-3.5 h-3.5" /> Indicação de Emenda criada
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleAprovarParaEmenda(drawerDemand)}
                    disabled={aprovandoEmenda}
                    className="btn-secondary text-xs py-1.5 px-3 text-brand-700"
                  >
                    {aprovandoEmenda ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <DollarSign className="w-3.5 h-3.5" />
                    )}
                    Aprovar p/ Indicação de Emenda
                  </button>
                ))}
              <button
                type="button"
                onClick={() => openEdit(drawerDemand)}
                className="btn-primary text-xs py-1.5 px-3 ml-auto"
              >
                <Pencil className="w-3.5 h-3.5" /> Editar Ficha
              </button>
            </div>
            {aprovarMsg && aprovarMsg.id === drawerDemand.id && (
              <p
                className={`-mt-3 text-[11px] ${aprovarMsg.type === 'ok' ? 'text-emerald-700' : 'text-brand-700'}`}
              >
                {aprovarMsg.text}
              </p>
            )}

            {/* Resumo Solicitante & Origem */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0]">
                <span className="text-slate-400 block text-[11px]">Solicitante</span>
                <strong className="text-slate-900 block mt-0.5">
                  {drawerDemand.stakeholder_name ?? drawerDemand.requester_name ?? '—'}
                </strong>
                {drawerDemand.requester_contact && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 mt-1 tabular">
                    <Phone className="w-3 h-3" /> {drawerDemand.requester_contact}
                  </span>
                )}
              </div>
              <div className="p-3 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0]">
                <span className="text-slate-400 block text-[11px]">Território & Setor</span>
                <strong className="text-slate-900 block mt-0.5">
                  {drawerDemand.municipality_name ?? 'Nacional / Brasília'}
                </strong>
                <span className="text-slate-500 block mt-0.5">
                  {SECTOR_LABELS[drawerDemand.sector ?? ''] ?? drawerDemand.category}
                </span>
              </div>
            </div>

            {drawerDemand.presence_date && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs flex items-center justify-between gap-2">
                <div>
                  <strong className="text-blue-900 block">
                    Atendimento Presencial · {fmtDateBR(drawerDemand.presence_date)}
                  </strong>
                  {(drawerDemand.presence_advisors?.length ?? 0) > 0 && (
                    <span className="text-blue-700">
                      Atendido por {drawerDemand.presence_advisors?.join(', ')}
                    </span>
                  )}
                </div>
                <Link
                  href={`/presenca?q=${encodeURIComponent(drawerDemand.requester_name?.split('(')[0]?.trim() ?? '')}`}
                  className="btn-secondary text-xs py-1 px-2.5 shrink-0"
                >
                  Ver Presença
                </Link>
              </div>
            )}

            {/* S2 — Editais Federais Compatíveis */}
            {(drawerDemand.matched_editais?.length ?? 0) > 0 && (
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    Editais Federais Abertos Compatíveis
                  </span>
                  <span className="text-[11px] font-bold text-emerald-700 tabular">
                    {drawerDemand.matched_editais?.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {drawerDemand.matched_editais?.map((ed) => (
                    <Link
                      key={ed.id}
                      href={`/editais/${ed.id}`}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white border border-emerald-200/80 hover:border-emerald-400"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{ed.titulo}</p>
                        <p className="text-[11px] text-slate-500">
                          {ed.ministerio}
                          {ed.data_encerramento ? ` · até ${fmtDateBR(ed.data_encerramento)}` : ''}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Vínculos Reais do Gabinete (Bloco A/B, Emenda, Matéria Legislativa, Ministério) */}
            <div className="rounded-xl border border-[#E2E8F0] p-3.5 space-y-3 text-xs bg-[#FAFAFA]">
              <span className="section-label block">Vínculos Oficiais</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">
                    Prefeitura (A) / Instituição (B)
                  </label>
                  <select
                    value={drawerDemand.stakeholder_id ?? ''}
                    onChange={(e) => {
                      const idVal = e.target.value ? Number(e.target.value) : null;
                      const stk = stakeholders.find((s) => s.id === idVal);
                      handleInlinePatch(
                        drawerDemand.id,
                        {
                          stakeholder_id: idVal,
                          ...(stk?.municipality_ibge && !drawerDemand.municipality_ibge
                            ? { municipality_ibge: stk.municipality_ibge }
                            : {}),
                        },
                        {
                          stakeholder_id: idVal,
                          stakeholder_name: stk ? stk.short_name || stk.name : null,
                          stakeholder_type: stk?.type ?? null,
                        },
                      );
                    }}
                    className="input text-xs py-1.5"
                  >
                    <option value="">Sem vínculo institucional</option>
                    {stakeholders.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.type === 'prefeitura' ? '[A] ' : '[B] '}
                        {s.short_name || s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">
                    Ministério / Órgão Destino
                  </label>
                  <input
                    defaultValue={drawerDemand.target_ministry ?? ''}
                    placeholder="Ex: Ministério da Saúde"
                    onBlur={(e) => {
                      const val = e.target.value.trim() || null;
                      if (val !== (drawerDemand.target_ministry ?? null)) {
                        handleInlinePatch(drawerDemand.id, { target_ministry: val });
                      }
                    }}
                    className="input text-xs py-1.5"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Emenda Vinculada</label>
                  <select
                    value={drawerDemand.emenda_id ?? ''}
                    onChange={(e) =>
                      handleInlinePatch(drawerDemand.id, {
                        emenda_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="input text-xs py-1.5"
                  >
                    <option value="">Nenhuma emenda vinculada</option>
                    {emendasOptions.map((em) => (
                      <option key={em.id} value={em.id}>
                        {em.ano} · {em.codigo_emenda ?? em.numero_emenda ?? `#${em.id}`} ·{' '}
                        {em.municipio ?? 'CE'} ({formatCompactBRL(em.valor_dotacao)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">
                    Matéria no Senado / Câmara
                  </label>
                  <select
                    value={
                      drawerDemand.senado_materia_id
                        ? `sen:${drawerDemand.senado_materia_id}`
                        : drawerDemand.proposition_id
                          ? `cam:${drawerDemand.proposition_id}`
                          : ''
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v) {
                        handleInlinePatch(drawerDemand.id, {
                          senado_materia_id: null,
                          proposition_id: null,
                        });
                      } else if (v.startsWith('sen:')) {
                        handleInlinePatch(drawerDemand.id, {
                          senado_materia_id: Number(v.slice(4)),
                          proposition_id: null,
                        });
                      } else if (v.startsWith('cam:')) {
                        handleInlinePatch(drawerDemand.id, {
                          proposition_id: Number(v.slice(4)),
                          senado_materia_id: null,
                        });
                      }
                    }}
                    className="input text-xs py-1.5"
                  >
                    <option value="">Nenhuma matéria vinculada</option>
                    {senadoOptions.map((sm) => (
                      <option key={`sen:${sm.id}`} value={`sen:${sm.id}`}>
                        [Senado] {sm.identificacao}
                      </option>
                    ))}
                    {camaraOptions.slice(0, 80).map((cp) => (
                      <option key={`cam:${cp.id}`} value={`cam:${cp.id}`}>
                        [Câmara] {cp.type} {cp.number}/{cp.year}
                      </option>
                    ))}
                  </select>
                </div>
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

            {/* Anexos PDF / Foto */}
            <div className="text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="section-label">Ofícios & Anexos</span>
                <label className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline cursor-pointer">
                  <Paperclip className="w-3.5 h-3.5" />
                  {uploadingFile ? 'Enviando…' : 'Anexar PDF / Foto'}
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingFile}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadFile(f, 'drawer_attachment');
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {(drawerDemand.attachment_urls?.length ?? 0) > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {drawerDemand.attachment_urls?.map((u, idx) => (
                    <a
                      key={u}
                      href={u}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0] text-slate-700 hover:border-brand-300"
                    >
                      <Paperclip className="w-3 h-3 text-slate-400" />
                      Anexo {idx + 1}
                      <ExternalLink className="w-3 h-3 text-slate-400" />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">Nenhum anexo enviado.</p>
              )}
            </div>

            {/* Nota Sigilosa */}
            <div className="text-xs space-y-1.5">
              <span className="section-label flex items-center gap-1">
                <Lock className="w-3 h-3 text-amber-600" /> Nota Reservada da Chefia
              </span>
              <textarea
                key={`conf-${drawerDemand.id}`}
                defaultValue={drawerDemand.confidential_notes ?? ''}
                rows={2}
                placeholder="Observação política sigilosa (não sai em ofícios ou fichas limpas)…"
                onBlur={(e) => {
                  const val = e.target.value.trim() || null;
                  if (val !== (drawerDemand.confidential_notes ?? null)) {
                    handleInlinePatch(drawerDemand.id, { confidential_notes: val });
                  }
                }}
                className="input text-xs w-full resize-none"
              />
            </div>

            {/* Linha do Tempo Cronológica de Despachos */}
            <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
              <span className="section-label block">
                Linha do Tempo de Despachos ({drawerDemand.updates?.length ?? 0})
              </span>

              <form onSubmit={handleAddDispatch} className="space-y-2 bg-[#FAFAFA] p-3 rounded-xl border border-[#E2E8F0]">
                <textarea
                  value={updateBody}
                  onChange={(e) => setUpdateBody(e.target.value)}
                  rows={2}
                  placeholder="Registrar novo despacho, protocolo SEI ou retorno…"
                  className="input text-xs w-full resize-none bg-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={updateConfidential}
                        onChange={(e) => setUpdateConfidential(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <Lock className="w-3 h-3 text-amber-600" /> Sigiloso
                    </label>

                    <label className="inline-flex items-center gap-1 text-slate-600 hover:text-brand-700 cursor-pointer">
                      <Paperclip className="w-3.5 h-3.5" />
                      {updateAttachmentUrl ? 'Arquivo anexado' : 'Anexo'}
                      <input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingFile}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadFile(f, 'dispatch');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={pending || !updateBody.trim()}
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    <Send className="w-3 h-3" /> Registrar
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {(drawerDemand.updates?.length ?? 0) === 0 ? (
                  <p className="text-xs text-slate-400 py-2">
                    {drawerDemand.notes
                      ? `Encaminhamento inicial: ${drawerDemand.notes}`
                      : 'Nenhum despacho registrado.'}
                  </p>
                ) : (
                  drawerDemand.updates?.map((u) => (
                    <div
                      key={u.id}
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        u.is_confidential
                          ? 'bg-amber-50/60 border-amber-200'
                          : 'bg-white border-[#E2E8F0]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <strong className="text-slate-800 flex items-center gap-1">
                          {u.is_confidential && <Lock className="w-3 h-3 text-amber-600" />}
                          {u.author_name}
                        </strong>
                        <span className="tabular">{fmtDateTimeBR(u.created_at)}</span>
                      </div>
                      <p className="text-slate-700 whitespace-pre-line">{u.body}</p>
                      {u.attachment_url && (
                        <a
                          href={u.attachment_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline pt-0.5"
                        >
                          <Paperclip className="w-3 h-3" /> Abrir documento anexado
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <DemandaModal
          members={members}
          municipalities={municipalities}
          stakeholders={stakeholders}
          initial={editing}
          onClose={(saved?: any) => {
            if (saved) {
              const mun = saved.municipality_id
                ? municipalities.find((m) => m.id === saved.municipality_id)
                : municipalities.find((m) => m.ibge_code === saved.municipality_ibge);
              const stk = saved.stakeholder_id
                ? stakeholders.find((s) => s.id === saved.stakeholder_id)
                : undefined;
              const enrichedSaved = {
                ...saved,
                municipality_name: mun?.name ?? null,
                municipality_ibge: mun?.ibge_code ?? saved.municipality_ibge ?? null,
                stakeholder_name: stk ? stk.short_name || stk.name : null,
                stakeholder_type: stk?.type ?? null,
              };
              setDemands((ds) => {
                const exists = ds.some((d) => d.id === saved.id);
                return exists
                  ? ds.map((d) => (d.id === saved.id ? { ...d, ...enrichedSaved } : d))
                  : [{ ...enrichedSaved, updates: [], matched_editais: [] }, ...ds];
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
