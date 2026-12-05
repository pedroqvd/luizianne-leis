'use client';

import { useMemo, useState, useTransition } from 'react';
import {
  createManualEmendaAction,
  createQuickEntityAction,
  importEmendasCsvAction,
  uploadEmendaEvidenceAction,
  upsertEmendaTrackingAction,
  type EmendaAllocationInput,
} from '@/app/(app)/actions/emendas';
import { formatCompactBRL } from '@/lib/utils';
import {
  Search,
  X,
  Download,
  Upload,
  Plus,
  Trash2,
  Loader2,
  Paperclip,
  ExternalLink,
  AlertCircle,
  DollarSign,
  Lock,
  Building2,
  MapPin,
  Landmark,
  FileText,
  ArrowRight,
  CheckCircle2,
  ShieldAlert,
  Scale,
  Map as MapIcon,
  FileSpreadsheet,
} from 'lucide-react';
import { RadarAntiPerdaPanel } from './components/RadarAntiPerdaPanel';
import { PonteEstadoPanel } from './components/PonteEstadoPanel';
import { LoaPlanejadorPanel } from './components/LoaPlanejadorPanel';
import { EquilibrioTerritorialPanel } from './components/EquilibrioTerritorialPanel';
import { ExtratoPdfButton } from './components/ExtratoPdfButton';
import { ImportPlanilhaModal } from './components/ImportPlanilhaModal';
import {
  EmendaChecklistImpedimentos,
  EmendaParcelasEstado,
  EmendaSaudeCampos,
  EmendaTimelineTrail,
} from './components/EmendaDossieExtras';

interface AllocationRow {
  id?: number;
  tipo_destinacao: string;
  municipality_ibge?: string | null;
  municipality_name?: string | null;
  stakeholder_id?: number | null;
  entidade_nome?: string | null;
  entidade_cnpj?: string | null;
  entidade_tipo?: string | null;
  objeto_especifico?: string | null;
  sector?: string | null;
  valor_indicado?: number | string | null;
  valor_empenhado?: number | string | null;
  valor_repassado_pago?: number | string | null;
  data_repasse?: string | null;
  documento_repasse?: string | null;
  execution_stage?: string | null;
  bottleneck_reason?: string | null;
  delivery_description?: string | null;
  delivered_at?: string | null;
  origin_demand_id?: number | null;
}

interface DocumentoRow {
  id: number;
  codigo_documento: string;
  fase: string;
  data_documento: string | null;
  valor: number | string | null;
  cnpj_favorecido: string | null;
  nome_favorecido: string | null;
  tipo_favorecido: string;
  orgao_superior: string | null;
  acao_orcamentaria: string | null;
  observacao: string | null;
}

interface EmendaRow {
  id: number;
  ano: number;
  casa?: string | null;
  source_origin?: string | null;
  codigo_emenda: string | null;
  numero_emenda: string | null;
  tipo_emenda: string | null;
  nome_autor?: string | null;
  descricao: string | null;
  descricao_funcao: string | null;
  descricao_subfuncao?: string | null;
  localidade_gasto?: string | null;
  esfera_destino_oficial?: string | null;
  valor_dotacao: number | string | null;
  valor_empenhado: number | string | null;
  valor_liquidado?: number | string | null;
  valor_pago: number | string | null;
  valor_resto_pago?: number | string | null;
  valor_pago_total?: number | string | null;
  orgao_orcamentario: string | null;
  unidade_gestora?: string | null;
  acao_orcamentaria?: string | null;
  favorecido_principal_nome?: string | null;
  favorecido_principal_cnpj?: string | null;
  municipio: string | null;
  uf: string | null;
  situacao: string | null;
  tracking: any | null;
  allocations: AllocationRow[];
  documentos: DocumentoRow[];
}

interface StakeholderItem {
  id: number;
  name: string;
  short_name: string | null;
  type: string;
  sub_type?: string | null;
  cnpj?: string | null;
  municipality_ibge: string | null;
}

interface Props {
  isAdmin?: boolean;
  rows: EmendaRow[];
  stakeholders: StakeholderItem[];
  municipalities: Array<{ ibge_code: string; name: string }>;
  demands: Array<{
    id: number;
    title: string;
    municipality_ibge: string | null;
    stakeholder_id: number | null;
  }>;
  initialSearch: string;
  initialMunicipioIbge: string;
  initialYear: string;
  initialStage: string;
  initialView?: string;
}

const STAGES = [
  { value: 'indicada', label: 'Indicada (LOA/Ofício)', style: 'bg-slate-100 text-slate-700 border-slate-200' },
  { value: 'no_estado_aguardando_repasse', label: 'No Estado (aguardando repasse)', style: 'bg-amber-50 text-amber-800 border-amber-200' },
  { value: 'aguardando_plano', label: 'Aguardando plano', style: 'bg-slate-100 text-slate-700 border-slate-200' },
  { value: 'em_licitacao', label: 'Em licitação / convênio', style: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'em_execucao', label: 'Em execução', style: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { value: 'entregue_inaugurado', label: 'Entregue na ponta', style: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 'travado_pendencia', label: 'Com entrave', style: 'bg-brand-50 text-brand-700 border-brand-200' },
];

const AUTORIA_OPTIONS = [
  { value: 'individual_luizianne', label: 'Individual Luizianne', short: 'Individual' },
  { value: 'bancada_apoiada_luizianne', label: 'Cota Bancada CE (Apoio Luizianne)', short: 'Cota Bancada' },
  { value: 'comissao_apoiada_luizianne', label: 'Cota Comissão (Apoio Luizianne)', short: 'Cota Comissão' },
  { value: 'articulacao_apoiada_luizianne', label: 'Articulação / Apoio Luizianne', short: 'Articulação' },
];

const ROTA_OPTIONS = [
  { value: 'a_definir', label: 'Rota a classificar', badge: 'A classificar', style: 'bg-slate-100 text-slate-600 border-slate-200' },
  { value: 'direto_municipio', label: 'Direto p/ Prefeitura / Fundo Municipal', badge: 'Direto Prefeitura', style: 'bg-sky-50 text-sky-800 border-sky-200' },
  { value: 'direto_entidade', label: 'Direto p/ Instituição / Entidade / OSC', badge: 'Direto Entidade', style: 'bg-violet-50 text-violet-800 border-violet-200' },
  { value: 'via_governo_estado', label: 'Via Governo do Estado (Ponte → Município/Entidade)', badge: 'Via Gov. Estado', style: 'bg-amber-50 text-amber-800 border-amber-200' },
  { value: 'pix_transferencia_especial', label: 'Transferência Especial (PIX)', badge: 'PIX Direto', style: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { value: 'execucao_federal_direta', label: 'Execução Direta Federal (DNOCS/Codevasf/IFCE/UFC)', badge: 'Exec. Federal', style: 'bg-slate-100 text-slate-700 border-slate-300' },
];

const DEST_KIND_OPTIONS = [
  { value: 'repasse_entidade', label: 'Destinado / Repassado à Instituição ou Entidade' },
  { value: 'repasse_municipio', label: 'Destinado / Repassado à Prefeitura / Fundo Municipal' },
  { value: 'obra_estadual_no_municipio', label: 'Executado pelo Estado em benefício do Município' },
  { value: 'ficou_governo_estado_uso_estadual', label: 'Ficou no Governo do Estado (uso estadual próprio)' },
  { value: 'ficou_governo_estado_pendente', label: 'Retido no Governo do Estado (pendente de repasse!)' },
];

const ENTITY_TYPE_OPTIONS = [
  { value: 'hospital_santa_casa', label: 'Hospital / Santa Casa / Maternidade' },
  { value: 'osc_associacao', label: 'Associação / OSC / Instituto / ONG' },
  { value: 'universidade_ifce', label: 'Universidade / IFCE / Escola Pública' },
  { value: 'prefeitura', label: 'Prefeitura Municipal' },
  { value: 'fundo_municipal', label: 'Fundo Municipal (Saúde / Assistência)' },
  { value: 'sindicato_cooperativa', label: 'Sindicato / Cooperativa / Assentamento' },
  { value: 'secretaria_estadual', label: 'Secretaria / Fundo do Governo do Estado' },
  { value: 'orgao_federal', label: 'Órgão / Autarquia Federal' },
  { value: 'outro', label: 'Outra Entidade' },
];

const MODALIDADES = [
  { value: 'individual', label: 'Individual' },
  { value: 'pix', label: 'PIX (Transf. Especial)' },
  { value: 'bancada', label: 'Bancada Cearense' },
  { value: 'comissao', label: 'Comissão' },
];

const SECTORS = [
  { value: 'saude', label: 'Saúde' },
  { value: 'educacao', label: 'Educação' },
  { value: 'cultura', label: 'Cultura' },
  { value: 'direitos_humanos', label: 'Direitos Humanos' },
  { value: 'mulheres_juventude', label: 'Mulheres & Juventude' },
  { value: 'agricultura_recursos_hidricos', label: 'Agricultura & Hídricos' },
  { value: 'infraestrutura', label: 'Infraestrutura' },
];

const ORGAOS_ESTADUAIS_SUGESTOES = [
  'SESA — Fundo Estadual de Saúde do Ceará',
  'SOP — Superintendência de Obras Públicas',
  'SDA — Secretaria do Desenvolvimento Agrário',
  'Secult — Secretaria da Cultura do Ceará',
  'SPS — Secretaria da Proteção Social',
  'Seduc — Secretaria da Educação do Ceará',
  'Cogerh / Sohidra — Recursos Hídricos',
];

const PAGE_SIZE = 60;

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function inferModalidade(tipo?: string | null): string {
  const t = (tipo ?? '').toLowerCase();
  if (t.includes('pix') || t.includes('especia')) return 'pix';
  if (t.includes('bancada')) return 'bancada';
  if (t.includes('comiss')) return 'comissao';
  return 'individual';
}

function inferRota(r: EmendaRow): string {
  if (r.tracking?.rota_recurso && r.tracking.rota_recurso !== 'a_definir') {
    return r.tracking.rota_recurso;
  }
  const mod = r.tracking?.modalidade ?? inferModalidade(r.tipo_emenda);
  if (mod === 'pix') return 'pix_transferencia_especial';
  if (r.esfera_destino_oficial === 'estadual') return 'via_governo_estado';
  const favUpper = (r.favorecido_principal_nome ?? '').toUpperCase();
  if (favUpper.includes('FUNDO ESTADUAL') || favUpper.includes('ESTADO DO CEARA')) {
    return 'via_governo_estado';
  }
  if (favUpper.includes('FUNDO MUNICIPAL') || favUpper.includes('MUNICIPIO DE')) {
    return 'direto_municipio';
  }
  if (favUpper) return 'direto_entidade';
  if (r.esfera_destino_oficial === 'municipal') return 'direto_municipio';
  return 'a_definir';
}

function valorLuizianneOf(r: EmendaRow): number {
  const cota = num(r.tracking?.valor_cota_luizianne);
  return cota > 0 ? cota : num(r.valor_dotacao);
}

function pagoTotalOf(r: EmendaRow): number {
  const tot = num(r.valor_pago_total);
  return tot > 0 ? tot : num(r.valor_pago) + num(r.valor_resto_pago);
}

function computeStateReconciliation(r: EmendaRow) {
  const basePagoUniao = num(r.tracking?.valor_recebido_estado) > 0
    ? num(r.tracking.valor_recebido_estado)
    : pagoTotalOf(r);
  const baseDestinado = valorLuizianneOf(r);

  let repassadoMunicipiosEntidades = 0;
  let usoEstadualDireto = 0;
  let retidoExplicito = 0;
  let indicadoPonta = 0;

  for (const a of r.allocations ?? []) {
    const valPagoFatia = num(a.valor_repassado_pago);
    const valIndFatia = num(a.valor_indicado);
    if (a.tipo_destinacao === 'ficou_governo_estado_uso_estadual') {
      usoEstadualDireto += valPagoFatia > 0 ? valPagoFatia : valIndFatia;
    } else if (a.tipo_destinacao === 'ficou_governo_estado_pendente') {
      retidoExplicito += valPagoFatia > 0 ? valPagoFatia : valIndFatia;
    } else {
      repassadoMunicipiosEntidades += valPagoFatia;
      indicadoPonta += valIndFatia;
    }
  }

  const saldoNaoRepassadoSobrePago = Math.max(
    0,
    Number((basePagoUniao - repassadoMunicipiosEntidades - usoEstadualDireto).toFixed(2)),
  );
  const ficouNoEstadoTotal = Number((usoEstadualDireto + Math.max(retidoExplicito, saldoNaoRepassadoSobrePago)).toFixed(2));
  const pendenteRepasseNoEstado = Math.max(retidoExplicito, saldoNaoRepassadoSobrePago);

  return {
    baseDestinado,
    basePagoUniao,
    indicadoPonta,
    repassadoMunicipiosEntidades,
    usoEstadualDireto,
    ficouNoEstadoTotal,
    pendenteRepasseNoEstado,
  };
}

export function EmendasClient({
  isAdmin = false,
  rows: initialRows,
  stakeholders: initialStakeholders,
  municipalities,
  demands,
  initialSearch,
  initialMunicipioIbge,
  initialYear,
  initialStage,
  initialView = 'emendas',
}: Props) {
  const [rows, setRows] = useState<EmendaRow[]>(initialRows);
  const [stakeholders, setStakeholders] = useState<StakeholderItem[]>(initialStakeholders);

  const [activeView, setActiveView] = useState<
    'emendas' | 'estado' | 'entidades' | 'municipios' | 'radar' | 'loa' | 'equilibrio'
  >(
    initialView === 'estado' ||
      initialView === 'entidades' ||
      initialView === 'municipios' ||
      initialView === 'radar' ||
      initialView === 'loa' ||
      initialView === 'equilibrio'
      ? initialView
      : 'emendas',
  );

  const [cycle, setCycle] = useState<'todos' | 'senado' | 'camara'>('todos');
  const [year, setYear] = useState(initialYear);
  const [autoriaFilter, setAutoriaFilter] = useState('');
  const [rotaFilter, setRotaFilter] = useState('');
  const [stage, setStage] = useState(initialStage);
  const [sector, setSector] = useState('');
  const [munIbge, setMunIbge] = useState(initialMunicipioIbge);
  const [search, setSearch] = useState(initialSearch);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [showImportXlsx, setShowImportXlsx] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const munByIbge = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of municipalities) m.set(x.ibge_code, x.name);
    return m;
  }, [municipalities]);

  const stkById = useMemo(() => {
    const m = new Map<number, StakeholderItem>();
    for (const s of stakeholders) m.set(s.id, s);
    return m;
  }, [stakeholders]);

  const years = useMemo(
    () => Array.from(new Set(rows.map((r) => r.ano))).sort((a, b) => b - a),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const targetMunName = munIbge ? (munByIbge.get(munIbge) ?? '').toLowerCase() : '';

    return rows.filter((r) => {
      const rCycle = r.ano >= 2027 ? 'senado' : 'camara';
      if (cycle !== 'todos' && rCycle !== cycle) return false;
      if (year && String(r.ano) !== year) return false;

      const rAutoria = r.tracking?.autoria_vinculo ?? 'individual_luizianne';
      if (autoriaFilter && rAutoria !== autoriaFilter) return false;

      const rRota = inferRota(r);
      if (rotaFilter && rRota !== rotaFilter) return false;

      const rStage = r.tracking?.execution_stage ?? null;
      if (stage === 'sem_acompanhamento') {
        if (r.tracking) return false;
      } else if (stage === 'pendente_estado') {
        const rec = computeStateReconciliation(r);
        if (rRota !== 'via_governo_estado' || (rec.pendenteRepasseNoEstado <= 0 && rStage !== 'no_estado_aguardando_repasse')) {
          return false;
        }
      } else if (stage && rStage !== stage) {
        return false;
      }

      if (sector) {
        const matchHeaderSec = r.tracking?.sector === sector;
        const matchAllocSec = (r.allocations ?? []).some((a) => a.sector === sector);
        if (!matchHeaderSec && !matchAllocSec) return false;
      }

      if (munIbge) {
        const byTrack = r.tracking?.real_municipality_ibge === munIbge;
        const byAlloc = (r.allocations ?? []).some((a) => a.municipality_ibge === munIbge);
        const byRawName = targetMunName && (r.municipio ?? '').toLowerCase() === targetMunName;
        if (!byTrack && !byAlloc && !byRawName) return false;
      }

      if (q) {
        const allocText = (r.allocations ?? [])
          .map((a) => `${a.entidade_nome ?? ''} ${a.entidade_cnpj ?? ''} ${a.municipality_name ?? ''} ${a.objeto_especifico ?? ''}`)
          .join(' ');
        const hay = [
          r.codigo_emenda,
          r.numero_emenda,
          r.tracking?.objeto_titulo,
          r.tracking?.objeto_detalhado,
          r.tracking?.orgao_estadual,
          r.tracking?.instrumento_estadual,
          r.descricao,
          r.descricao_funcao,
          r.descricao_subfuncao,
          r.acao_orcamentaria,
          r.favorecido_principal_nome,
          r.favorecido_principal_cnpj,
          r.municipio,
          r.orgao_orcamentario,
          r.tracking?.real_municipality_name,
          allocText,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [rows, cycle, year, autoriaFilter, rotaFilter, stage, sector, munIbge, search, munByIbge]);

  const kpi = useMemo(() => {
    let destinadoLuizianne = 0;
    let empenhado = 0;
    let pagoTotal = 0;
    let restoPago = 0;
    let viaEstadoTotal = 0;
    let viaEstadoCount = 0;
    let pendenteNoEstadoValor = 0;
    let entregues = 0;
    let atencaoCount = 0;

    for (const r of filtered) {
      const dest = valorLuizianneOf(r);
      const pago = pagoTotalOf(r);
      const rRota = inferRota(r);
      const rStage = r.tracking?.execution_stage ?? null;

      destinadoLuizianne += dest;
      empenhado += num(r.valor_empenhado);
      pagoTotal += pago;
      restoPago += num(r.valor_resto_pago);

      if (rRota === 'via_governo_estado') {
        viaEstadoTotal += dest;
        viaEstadoCount++;
        const rec = computeStateReconciliation(r);
        pendenteNoEstadoValor += rec.pendenteRepasseNoEstado;
      }

      if (rStage === 'entregue_inaugurado') entregues++;
      if (rStage === 'travado_pendencia' || rStage === 'no_estado_aguardando_repasse') {
        atencaoCount++;
      }
    }

    return {
      destinadoLuizianne,
      empenhado,
      pagoTotal,
      restoPago,
      viaEstadoTotal,
      viaEstadoCount,
      pendenteNoEstadoValor,
      entregues,
      atencaoCount,
    };
  }, [filtered]);

  // Visão 2: Somente recursos da Luizianne enviados VIA GOVERNO DO ESTADO
  const stateBridgeRows = useMemo(() => {
    return filtered
      .filter((r) => inferRota(r) === 'via_governo_estado')
      .map((r) => ({ row: r, rec: computeStateReconciliation(r) }));
  }, [filtered]);

  const stateBridgeTotals = useMemo(() => {
    return stateBridgeRows.reduce(
      (acc, { rec }) => {
        acc.destinado += rec.baseDestinado;
        acc.pagoAoEstado += rec.basePagoUniao;
        acc.repassadoPonta += rec.repassadoMunicipiosEntidades;
        acc.usoEstadual += rec.usoEstadualDireto;
        acc.pendenteNoEstado += rec.pendenteRepasseNoEstado;
        return acc;
      },
      { destinado: 0, pagoAoEstado: 0, repassadoPonta: 0, usoEstadual: 0, pendenteNoEstado: 0 },
    );
  }, [stateBridgeRows]);

  // Visão 3: Agrupamento por Instituição / Entidade
  const entitiesSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        nome: string;
        cnpj: string | null;
        stakeholderId: number | null;
        tipoLabel: string;
        municipio: string;
        emendasIds: Set<number>;
        destinado: number;
        pago: number;
        entregues: number;
        viaEstadoCount: number;
      }
    >();

    for (const r of filtered) {
      const rRota = inferRota(r);
      if (r.allocations && r.allocations.length > 0) {
        for (const a of r.allocations) {
          const stk = a.stakeholder_id ? stkById.get(Number(a.stakeholder_id)) : null;
          const nome =
            stk?.name ||
            a.entidade_nome ||
            (a.municipality_name ? `Prefeitura / Fundo Municipal de ${a.municipality_name}` : 'Entidade a detalhar');
          const cnpj = a.entidade_cnpj || stk?.cnpj || null;
          const key = `${nome.toUpperCase()}::${a.municipality_ibge ?? ''}`;
          const tipoOpt = ENTITY_TYPE_OPTIONS.find((x) => x.value === a.entidade_tipo);
          const cur = map.get(key) ?? {
            key,
            nome,
            cnpj,
            stakeholderId: stk?.id ?? null,
            tipoLabel: tipoOpt?.label ?? (stk?.type === 'prefeitura' ? 'Prefeitura Municipal' : 'Instituição / Entidade'),
            municipio: a.municipality_name || (a.municipality_ibge ? munByIbge.get(a.municipality_ibge) ?? '—' : 'Âmbito Estadual'),
            emendasIds: new Set<number>(),
            destinado: 0,
            pago: 0,
            entregues: 0,
            viaEstadoCount: 0,
          };
          cur.emendasIds.add(r.id);
          cur.destinado += num(a.valor_indicado) > 0 ? num(a.valor_indicado) : valorLuizianneOf(r) / r.allocations.length;
          cur.pago += num(a.valor_repassado_pago);
          if (a.execution_stage === 'entregue_inaugurado') cur.entregues++;
          if (rRota === 'via_governo_estado') cur.viaEstadoCount++;
          map.set(key, cur);
        }
      } else {
        const stk = r.tracking?.stakeholder_id ? stkById.get(Number(r.tracking.stakeholder_id)) : null;
        const nome =
          stk?.name ||
          r.favorecido_principal_nome ||
          (r.tracking?.real_municipality_name
            ? `Município de ${r.tracking.real_municipality_name}`
            : r.municipio || 'Beneficiário ainda não classificado');
        const cnpj = stk?.cnpj || r.favorecido_principal_cnpj || null;
        const munLabel = r.tracking?.real_municipality_name || r.municipio || '—';
        const key = `${nome.toUpperCase()}::${munLabel}`;
        const cur = map.get(key) ?? {
          key,
          nome,
          cnpj,
          stakeholderId: stk?.id ?? null,
          tipoLabel:
            stk?.type === 'prefeitura'
              ? 'Prefeitura Municipal'
              : rRota === 'via_governo_estado'
                ? 'Fundo / Órgão Estadual (aguardando desmembramento)'
                : 'Instituição / Entidade',
          municipio: munLabel,
          emendasIds: new Set<number>(),
          destinado: 0,
          pago: 0,
          entregues: 0,
          viaEstadoCount: 0,
        };
        cur.emendasIds.add(r.id);
        cur.destinado += valorLuizianneOf(r);
        cur.pago += pagoTotalOf(r);
        if (r.tracking?.execution_stage === 'entregue_inaugurado') cur.entregues++;
        if (rRota === 'via_governo_estado') cur.viaEstadoCount++;
        map.set(key, cur);
      }
    }

    return Array.from(map.values()).sort((a, b) => b.destinado - a.destinado);
  }, [filtered, stkById, munByIbge]);

  // Visão 4: Agrupamento por Município (Separando Bloco A Prefeitura vs Bloco B Entidades + Via Estado)
  const municipalitiesSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        ibge: string;
        municipio: string;
        emendasIds: Set<number>;
        destinadoTotal: number;
        pagoPrefeituraBlocoA: number;
        pagoEntidadesBlocoB: number;
        vindoViaEstado: number;
        entidadesNomes: Set<string>;
      }
    >();

    for (const r of filtered) {
      const rRota = inferRota(r);
      if (r.allocations && r.allocations.length > 0) {
        for (const a of r.allocations) {
          if (a.tipo_destinacao.startsWith('ficou_governo_estado')) continue;
          const mName =
            a.municipality_name ||
            (a.municipality_ibge ? munByIbge.get(a.municipality_ibge) : null) ||
            'Município a definir';
          const key = a.municipality_ibge || mName;
          const cur = map.get(key) ?? {
            ibge: a.municipality_ibge || '',
            municipio: mName,
            emendasIds: new Set<number>(),
            destinadoTotal: 0,
            pagoPrefeituraBlocoA: 0,
            pagoEntidadesBlocoB: 0,
            vindoViaEstado: 0,
            entidadesNomes: new Set<string>(),
          };
          cur.emendasIds.add(r.id);
          const ind = num(a.valor_indicado);
          const pg = num(a.valor_repassado_pago);
          cur.destinadoTotal += ind;
          const isPref =
            a.tipo_destinacao === 'repasse_municipio' ||
            a.entidade_tipo === 'prefeitura' ||
            a.entidade_tipo === 'fundo_municipal';
          if (isPref) cur.pagoPrefeituraBlocoA += pg;
          else cur.pagoEntidadesBlocoB += pg;
          if (rRota === 'via_governo_estado') cur.vindoViaEstado += pg > 0 ? pg : ind;
          if (a.entidade_nome) cur.entidadesNomes.add(a.entidade_nome);
          map.set(key, cur);
        }
      } else if (r.tracking?.real_municipality_name || (r.municipio && r.esfera_destino_oficial === 'municipal')) {
        const mName = r.tracking?.real_municipality_name || r.municipio || '—';
        const ibge = r.tracking?.real_municipality_ibge || '';
        const key = ibge || mName.toUpperCase();
        const stk = r.tracking?.stakeholder_id ? stkById.get(Number(r.tracking.stakeholder_id)) : null;
        const cur = map.get(key) ?? {
          ibge,
          municipio: mName,
          emendasIds: new Set<number>(),
          destinadoTotal: 0,
          pagoPrefeituraBlocoA: 0,
          pagoEntidadesBlocoB: 0,
          vindoViaEstado: 0,
          entidadesNomes: new Set<string>(),
        };
        cur.emendasIds.add(r.id);
        const dest = valorLuizianneOf(r);
        const pg = pagoTotalOf(r);
        cur.destinadoTotal += dest;
        if (!stk || stk.type === 'prefeitura') cur.pagoPrefeituraBlocoA += pg;
        else cur.pagoEntidadesBlocoB += pg;
        if (rRota === 'via_governo_estado') cur.vindoViaEstado += pg;
        if (stk?.name) cur.entidadesNomes.add(stk.name);
        map.set(key, cur);
      }
    }

    return Array.from(map.values()).sort((a, b) => b.destinadoTotal - a.destinadoTotal);
  }, [filtered, munByIbge, stkById]);

  const selected = selectedId != null ? (rows.find((r) => r.id === selectedId) ?? null) : null;

  function exportCompleteCsv() {
    const header = [
      'Ano',
      'Codigo_Emenda',
      'Origem_Luizianne',
      'Rota_do_Recurso',
      'Orgao_Estadual_Intermediario',
      'Instrumento_Estadual_MAPP',
      'Objeto_Claro',
      'Ministerio_Orgao_Federal',
      'Municipio_Destino',
      'Instituicao_Entidade_Beneficiada',
      'CNPJ_Entidade',
      'Tipo_Destinacao',
      'Valor_Destinado_Luizianne_RS',
      'Valor_Empenhado_RS',
      'Valor_Pago_ou_Repassado_RS',
      'Saldo_Retido_no_Estado_RS',
      'Etapa_na_Ponta',
      'Entrega_ou_Entrave',
    ];

    const outLines: any[][] = [];
    for (const r of filtered) {
      const rAutoria = AUTORIA_OPTIONS.find((a) => a.value === (r.tracking?.autoria_vinculo ?? 'individual_luizianne'))?.label ?? 'Individual Luizianne';
      const rRotaObj = ROTA_OPTIONS.find((x) => x.value === inferRota(r));
      const rec = computeStateReconciliation(r);
      const obj = r.tracking?.objeto_titulo || r.descricao || r.descricao_funcao || '';

      if (r.allocations && r.allocations.length > 0) {
        for (const a of r.allocations) {
          const st = STAGES.find((s) => s.value === (a.execution_stage ?? r.tracking?.execution_stage));
          outLines.push([
            r.ano,
            r.codigo_emenda ?? r.numero_emenda ?? '',
            rAutoria,
            rRotaObj?.label ?? '',
            r.tracking?.orgao_estadual ?? '',
            r.tracking?.instrumento_estadual ?? '',
            a.objeto_especifico || obj,
            r.orgao_orcamentario ?? '',
            a.municipality_name ?? (a.tipo_destinacao.startsWith('ficou_governo_estado') ? 'Governo do Estado (CE)' : ''),
            a.entidade_nome ?? '',
            a.entidade_cnpj ?? '',
            DEST_KIND_OPTIONS.find((k) => k.value === a.tipo_destinacao)?.label ?? a.tipo_destinacao,
            num(a.valor_indicado),
            num(a.valor_empenhado),
            num(a.valor_repassado_pago),
            inferRota(r) === 'via_governo_estado' ? rec.ficouNoEstadoTotal : 0,
            st?.label ?? '',
            [a.delivery_description, a.bottleneck_reason].filter(Boolean).join(' | '),
          ]);
        }
      } else {
        const st = STAGES.find((s) => s.value === r.tracking?.execution_stage);
        const stk = r.tracking?.stakeholder_id ? stkById.get(Number(r.tracking.stakeholder_id)) : null;
        outLines.push([
          r.ano,
          r.codigo_emenda ?? r.numero_emenda ?? '',
          rAutoria,
          rRotaObj?.label ?? '',
          r.tracking?.orgao_estadual ?? '',
          r.tracking?.instrumento_estadual ?? '',
          obj,
          r.orgao_orcamentario ?? '',
          r.tracking?.real_municipality_name ?? r.municipio ?? '',
          stk?.name ?? r.favorecido_principal_nome ?? '',
          stk?.cnpj ?? r.favorecido_principal_cnpj ?? '',
          'Geral da Emenda',
          valorLuizianneOf(r),
          num(r.valor_empenhado),
          pagoTotalOf(r),
          inferRota(r) === 'via_governo_estado' ? rec.ficouNoEstadoTotal : 0,
          st?.label ?? 'Sem acompanhamento',
          [r.tracking?.delivery_description, r.tracking?.bottleneck_reason].filter(Boolean).join(' | '),
        ]);
      }
    }

    const csv =
      '\uFEFF' +
      [header, ...outLines]
        .map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';'))
        .join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `rastreio-emendas-luizianne-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportCsvFile(file: File) {
    setImportingCsv(true);
    setBannerMsg(null);
    try {
      const text = await file.text();
      const rawLines = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (rawLines.length < 2) {
        throw new Error('A planilha CSV precisa ter cabeçalho e ao menos 1 linha.');
      }

      const sep = rawLines[0].includes(';') ? ';' : ',';
      const splitCsv = (line: string) =>
        line
          .split(sep)
          .map((cell) => cell.trim().replace(/^"|"$/g, '').replace(/""/g, '"'));

      const headers = splitCsv(rawLines[0]).map((h) =>
        h
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase(),
      );

      const findCol = (...terms: string[]) =>
        headers.findIndex((h) => terms.some((t) => h.includes(t)));

      const idxAno = findCol('ano');
      const idxCod = findCol('codigo', 'emenda', 'oficio');
      const idxObj = findCol('objeto', 'descricao', 'acao', 'finalidade', 'titulo');
      const idxMun = findCol('municipio', 'cidade');
      const idxEnt = findCol('entidade', 'instituicao', 'beneficiario', 'favorecido', 'hospital');
      const idxCnpj = findCol('cnpj');
      const idxEstado = findCol('estado', 'secretaria_estadual', 'orgao_estadual');
      const idxMin = findCol('ministerio', 'orgao_federal');
      const idxValInd = findCol('indicado', 'dotacao', 'valor', 'cota');
      const idxValPago = findCol('pago', 'repassado');

      const parsedItems: Parameters<typeof importEmendasCsvAction>[0] = [];
      for (let i = 1; i < rawLines.length; i++) {
        const cols = splitCsv(rawLines[i]);
        const objText = (idxObj >= 0 ? cols[idxObj] : '') || cols[1] || '';
        const rawVal = idxValInd >= 0 ? cols[idxValInd] : '';
        const val = Number(
          String(rawVal || '0')
            .replace(/[R$\s.]/g, '')
            .replace(',', '.'),
        );
        if (!objText || !Number.isFinite(val) || val <= 0) continue;

        const pagoVal =
          idxValPago >= 0 && cols[idxValPago]
            ? Number(String(cols[idxValPago]).replace(/[R$\s.]/g, '').replace(',', '.'))
            : 0;

        parsedItems.push({
          ano: idxAno >= 0 && Number(cols[idxAno]) ? Number(cols[idxAno]) : new Date().getFullYear(),
          codigo_emenda: idxCod >= 0 ? cols[idxCod] : undefined,
          objeto_titulo: objText,
          municipality_name: idxMun >= 0 ? cols[idxMun] : undefined,
          entidade_nome: idxEnt >= 0 ? cols[idxEnt] : undefined,
          entidade_cnpj: idxCnpj >= 0 ? cols[idxCnpj] : undefined,
          orgao_estadual: idxEstado >= 0 ? cols[idxEstado] : undefined,
          orgao_orcamentario: idxMin >= 0 ? cols[idxMin] : undefined,
          valor_indicado: val,
          valor_pago: Number.isFinite(pagoVal) ? pagoVal : 0,
        });
      }

      if (parsedItems.length === 0) {
        throw new Error(
          'Não identificamos linhas com Objeto e Valor. Use colunas como: Ano;Codigo;Objeto;Municipio;Entidade;Valor;Pago.',
        );
      }

      const res = await importEmendasCsvAction(parsedItems);
      setBannerMsg({
        type: 'ok',
        text: `${res.importedCount} indicação(ões)/emenda(s) importada(s)! Recarregando dados…`,
      });
      window.location.reload();
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err?.message ?? 'Erro ao importar CSV.' });
    } finally {
      setImportingCsv(false);
    }
  }

  const hasFilter = !!(
    cycle !== 'todos' ||
    year ||
    autoriaFilter ||
    rotaFilter ||
    stage ||
    sector ||
    munIbge ||
    search
  );

  return (
    <div className="space-y-4 animate-fade-in-up">
      {/* Cabeçalho Minimalista */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h1 className="page-title">Emendas Parlamentares</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Recursos de autoria da Senadora Luizianne Lins ou cotas apoiadas por ela (diretos e via Governo do Estado)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="btn-primary text-xs py-2 px-3"
          >
            <Plus className="w-3.5 h-3.5" /> Nova Emenda / Indicação
          </button>
          <label className="btn-secondary text-xs py-2 px-3 cursor-pointer">
            {importingCsv ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Importar .CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              disabled={importingCsv}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportCsvFile(f);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => setShowImportXlsx(true)}
            className="btn-secondary text-xs py-2 px-3"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Importar .XLSX
          </button>
          <button
            type="button"
            onClick={exportCompleteCsv}
            className="btn-secondary text-xs py-2 px-3"
          >
            <Download className="w-3.5 h-3.5" /> Exportar .CSV
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div
          className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-center justify-between ${
            bannerMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-brand-50 border-brand-200 text-brand-800'
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button type="button" onClick={() => setBannerMsg(null)} className="text-slate-400 hover:text-slate-700">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPIs Executivos Clicáveis */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="stat-card py-3">
          <p className="section-label">Destinado (Luizianne)</p>
          <p className="text-lg font-bold text-slate-900 tabular mt-1">
            {formatCompactBRL(kpi.destinadoLuizianne)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">{filtered.length} emenda(s)</p>
        </div>

        <div className="stat-card py-3">
          <p className="section-label">Empenhado</p>
          <p className="text-lg font-bold text-slate-800 tabular mt-1">
            {formatCompactBRL(kpi.empenhado)}
          </p>
        </div>

        <div className="stat-card py-3">
          <p className="section-label">Pago Total (+ RAP)</p>
          <p className="text-lg font-bold text-emerald-700 tabular mt-1">
            {formatCompactBRL(kpi.pagoTotal)}
          </p>
          {kpi.restoPago > 0 && (
            <p className="text-[10px] text-slate-500 mt-0.5">
              Inclui {formatCompactBRL(kpi.restoPago)} via RAP
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveView(activeView === 'estado' ? 'emendas' : 'estado');
          }}
          className={`stat-card py-3 text-left transition-all ${
            activeView === 'estado' ? 'ring-2 ring-amber-500' : ''
          }`}
        >
          <p className="section-label">Via Gov. do Estado</p>
          <p className="text-lg font-bold text-amber-700 tabular mt-1">
            {formatCompactBRL(kpi.viaEstadoTotal)}
          </p>
          <p className="text-[10px] text-slate-500 mt-0.5">
            {kpi.viaEstadoCount} emenda(s) · clique p/ conciliar
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStage(stage === 'entregue_inaugurado' ? '' : 'entregue_inaugurado')}
          className={`stat-card py-3 text-left ${
            stage === 'entregue_inaugurado' ? 'ring-2 ring-emerald-500' : ''
          }`}
        >
          <p className="section-label">Entregues na Ponta</p>
          <p className="text-lg font-bold text-emerald-700 tabular mt-1">{kpi.entregues}</p>
        </button>

        <button
          type="button"
          onClick={() => setStage(stage === 'pendente_estado' ? '' : 'pendente_estado')}
          className={`stat-card py-3 text-left ${
            stage === 'pendente_estado' ? 'ring-2 ring-brand-500' : ''
          }`}
        >
          <p className="section-label">Retido / Com Entrave</p>
          <p className="text-lg font-bold text-brand-600 tabular mt-1">
            {kpi.pendenteNoEstadoValor > 0
              ? formatCompactBRL(kpi.pendenteNoEstadoValor)
              : kpi.atencaoCount}
          </p>
          <p className="text-[10px] text-slate-500 mt-0.5">
            {kpi.atencaoCount} c/ pendência ou aguardando Estado
          </p>
        </button>
      </div>

      {/* Abas de Organização Clara (4 Visões) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ['emendas', 'Todas as Emendas', FileText, filtered.length],
              ['estado', 'Via Governo do Estado (Ponte)', Landmark, stateBridgeRows.length],
              ['entidades', 'Por Instituição / Entidade', Building2, entitiesSummary.length],
              ['municipios', 'Por Município', MapPin, municipalitiesSummary.length],
            ] as const
          ).map(([key, label, Icon, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveView(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                activeView === key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-[#E2E8F0] hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  activeView === key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {count}
              </span>
            </button>
          ))}
          {(
            [
              ['radar', 'Radar Anti-Perda', ShieldAlert],
              ['loa', 'Planejador LOA', Scale],
              ['equilibrio', 'Equilíbrio Territorial', MapIcon],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveView(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                activeView === key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-[#E2E8F0] hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Visões sob demanda (Etapas M2, M4 e E2): carregam dados só ao abrir a aba */}
      {activeView === 'radar' && (
        <RadarAntiPerdaPanel onOpenEmenda={(id) => setSelectedId(id)} />
      )}
      {activeView === 'loa' && <LoaPlanejadorPanel />}
      {activeView === 'equilibrio' && (
        <EquilibrioTerritorialPanel
          onFilterMunicipio={(ibge) => {
            setMunIbge(ibge);
            setActiveView('emendas');
          }}
        />
      )}

      {/* Barra de Filtros */}
      <div className="card-surface p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ['todos', 'Todos'],
              ['senado', 'Senado 2027+'],
              ['camara', 'Câmara 2015–2027'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setCycle(k)}
              className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                cycle === k
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-white text-slate-600 border-[#E2E8F0] hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}

          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="">Ano</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            value={autoriaFilter}
            onChange={(e) => setAutoriaFilter(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="">Origem Luizianne</option>
            {AUTORIA_OPTIONS.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>

          <select
            value={rotaFilter}
            onChange={(e) => setRotaFilter(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="">Rota do recurso</option>
            {ROTA_OPTIONS.map((ro) => (
              <option key={ro.value} value={ro.value}>
                {ro.badge}
              </option>
            ))}
          </select>

          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="">Situação</option>
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
            <option value="pendente_estado">Com saldo pendente no Estado</option>
            <option value="sem_acompanhamento">Sem classificação ainda</option>
          </select>

          <select
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto"
          >
            <option value="">Área / Setor</option>
            {SECTORS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            value={munIbge}
            onChange={(e) => setMunIbge(e.target.value)}
            className="input text-xs py-1 px-2.5 w-auto max-w-[160px]"
          >
            <option value="">Município</option>
            {municipalities.map((m) => (
              <option key={m.ibge_code} value={m.ibge_code}>
                {m.name}
              </option>
            ))}
          </select>

          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setCycle('todos');
                setYear('');
                setAutoriaFilter('');
                setRotaFilter('');
                setStage('');
                setSector('');
                setMunIbge('');
                setSearch('');
              }}
              className="text-slate-500 hover:text-brand-700 underline px-1"
            >
              Limpar
            </button>
          )}
        </div>

        <div className="relative min-w-[230px] sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Código, entidade, CNPJ, cidade, objeto…"
            className="input text-xs pl-8 py-1.5"
          />
        </div>
      </div>

      {/* ========================================================================
          VISÃO 1: TODAS AS EMENDAS (TABELA EXECUTIVA RICA E DESCRITIVA)
         ======================================================================== */}
      {activeView === 'emendas' && (
        <>
          {filtered.length === 0 ? (
            <div className="card-surface py-14 text-center text-slate-400 text-xs space-y-2">
              <DollarSign className="w-7 h-7 mx-auto opacity-30" />
              <p>Nenhuma emenda encontrada para os filtros atuais.</p>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn-secondary text-xs mx-auto"
              >
                <Plus className="w-3.5 h-3.5" /> Cadastrar Indicação / Emenda da Luizianne
              </button>
            </div>
          ) : (
            <div className="card-surface overflow-hidden">
              <div className="overflow-x-auto">
                <table className="table-dense text-xs">
                  <thead>
                    <tr>
                      <th>Código · Origem Luizianne</th>
                      <th>Objeto & Descrição</th>
                      <th>Rota do Recurso</th>
                      <th>Município & Instituição / Entidade</th>
                      <th className="text-right">Destinado</th>
                      <th className="text-right">Pago (+ RAP)</th>
                      <th>Situação na Ponta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, limit).map((r) => {
                      const rRota = inferRota(r);
                      const rotaMeta = ROTA_OPTIONS.find((x) => x.value === rRota) ?? ROTA_OPTIONS[0];
                      const autoriaMeta =
                        AUTORIA_OPTIONS.find((a) => a.value === (r.tracking?.autoria_vinculo ?? 'individual_luizianne')) ??
                        AUTORIA_OPTIONS[0];
                      const st = STAGES.find((s) => s.value === r.tracking?.execution_stage);
                      const rec = rRota === 'via_governo_estado' ? computeStateReconciliation(r) : null;

                      const primaryObj =
                        r.tracking?.objeto_titulo ||
                        r.descricao ||
                        [r.descricao_funcao, r.descricao_subfuncao].filter(Boolean).join(' — ') ||
                        'Objeto aguardando detalhamento';
                      const subObj = [
                        r.orgao_orcamentario,
                        r.acao_orcamentaria ||
                          (r.tracking?.objeto_titulo && r.descricao && r.descricao !== r.tracking.objeto_titulo
                            ? r.descricao
                            : null),
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      const allocs = r.allocations ?? [];
                      const firstAlloc = allocs[0];
                      const stk = r.tracking?.stakeholder_id
                        ? stkById.get(Number(r.tracking.stakeholder_id))
                        : firstAlloc?.stakeholder_id
                          ? stkById.get(Number(firstAlloc.stakeholder_id))
                          : null;

                      const munDisplay =
                        firstAlloc?.municipality_name ||
                        r.tracking?.real_municipality_name ||
                        (r.esfera_destino_oficial === 'municipal' ? r.municipio : null) ||
                        (rRota === 'via_governo_estado' ? 'A definir município(s) do repasse' : r.municipio || '—');

                      const entityDisplay =
                        firstAlloc?.entidade_nome ||
                        stk?.short_name ||
                        stk?.name ||
                        r.favorecido_principal_nome ||
                        'Entidade / Prefeitura a vincular';

                      return (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedId(r.id)}
                          className="cursor-pointer hover:bg-slate-50/80"
                        >
                          <td className="whitespace-nowrap">
                            <p className="font-semibold text-slate-900">
                              {r.ano} · {r.codigo_emenda ?? r.numero_emenda ?? `#${r.id}`}
                            </p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {autoriaMeta.short}
                              {r.tracking?.numero_oficio_indicacao
                                ? ` · Of. ${r.tracking.numero_oficio_indicacao}`
                                : ''}
                            </p>
                          </td>

                          <td className="max-w-[290px]">
                            <p className="font-medium text-slate-900 line-clamp-2 leading-snug">
                              {primaryObj}
                            </p>
                            {subObj && (
                              <p className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">
                                {subObj}
                              </p>
                            )}
                          </td>

                          <td className="whitespace-nowrap">
                            <span className={`badge border text-[10px] ${rotaMeta.style}`}>
                              {rotaMeta.badge}
                            </span>
                            {r.tracking?.orgao_estadual && (
                              <p className="text-[10px] text-slate-500 truncate max-w-[150px] mt-0.5">
                                {r.tracking.orgao_estadual}
                              </p>
                            )}
                          </td>

                          <td className="max-w-[240px]">
                            <p className="font-semibold text-slate-800 truncate">
                              {munDisplay}
                              {allocs.length > 1 && (
                                <span className="ml-1 text-[10px] font-semibold text-brand-700">
                                  +{allocs.length - 1} destino(s)
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{entityDisplay}</p>
                          </td>

                          <td className="text-right tabular font-medium whitespace-nowrap">
                            {formatCompactBRL(valorLuizianneOf(r))}
                            {num(r.tracking?.valor_cota_luizianne) > 0 &&
                              num(r.valor_dotacao) > num(r.tracking?.valor_cota_luizianne) && (
                                <p className="text-[10px] text-slate-400">cota Luizianne</p>
                              )}
                          </td>

                          <td className="text-right tabular whitespace-nowrap">
                            <span className="font-semibold text-emerald-700">
                              {formatCompactBRL(pagoTotalOf(r))}
                            </span>
                            {rec && rec.pendenteRepasseNoEstado > 0 && (
                              <p className="text-[10px] text-amber-700 font-medium">
                                {formatCompactBRL(rec.pendenteRepasseNoEstado)} no Estado
                              </p>
                            )}
                          </td>

                          <td className="whitespace-nowrap">
                            {st ? (
                              <span className={`badge border text-[10px] ${st.style}`}>
                                {st.label}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">Classificar →</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filtered.length > limit && (
                <div className="p-3 text-center border-t border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() => setLimit((l) => l + PAGE_SIZE)}
                    className="btn-secondary text-xs py-1.5 px-4"
                  >
                    Mostrar mais ({filtered.length - limit})
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ========================================================================
          VISÃO 2: VIA GOVERNO DO ESTADO (CONCILIAÇÃO: REPASSADO × FICOU NO ESTADO)
         ======================================================================== */}
      {activeView === 'estado' && (
        <div className="space-y-3">
          <PonteEstadoPanel onOpenEmenda={(id) => setSelectedId(id)} />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="stat-card py-3">
              <p className="section-label">Destinado pela Luizianne via Estado</p>
              <p className="text-lg font-bold text-slate-900 tabular mt-1">
                {formatCompactBRL(stateBridgeTotals.destinado)}
              </p>
            </div>
            <div className="stat-card py-3">
              <p className="section-label">Pago pela União ao Estado</p>
              <p className="text-lg font-bold text-slate-900 tabular mt-1">
                {formatCompactBRL(stateBridgeTotals.pagoAoEstado)}
              </p>
            </div>
            <div className="stat-card py-3">
              <p className="section-label">Já Repassado a Municípios / Entidades</p>
              <p className="text-lg font-bold text-emerald-700 tabular mt-1">
                {formatCompactBRL(stateBridgeTotals.repassadoPonta)}
              </p>
            </div>
            <div className="stat-card py-3">
              <p className="section-label">Ficou no Governo do Estado</p>
              <p className="text-lg font-bold text-amber-700 tabular mt-1">
                {formatCompactBRL(stateBridgeTotals.usoEstadual + stateBridgeTotals.pendenteNoEstado)}
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5">
                {formatCompactBRL(stateBridgeTotals.pendenteNoEstado)} pendente ·{' '}
                {formatCompactBRL(stateBridgeTotals.usoEstadual)} uso estadual
              </p>
            </div>
          </div>

          {stateBridgeRows.length === 0 ? (
            <div className="card-surface py-12 text-center text-xs text-slate-500 space-y-2">
              <Landmark className="w-7 h-7 mx-auto opacity-30" />
              <p>
                Nenhuma emenda marcada na rota <strong>Via Governo do Estado</strong> ainda.
              </p>
              <p className="text-slate-400">
                Abra qualquer emenda destinada via Fundo/Secretaria Estadual (SESA, SOP, SDA, Secult) e selecione &ldquo;Via Governo do Estado&rdquo; para acompanhar os repasses.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {stateBridgeRows.map(({ row: r, rec }) => {
                const denom = Math.max(rec.basePagoUniao, rec.baseDestinado, 1);
                const pctRepassado = Math.min(100, Math.round((rec.repassadoMunicipiosEntidades / denom) * 100));
                const pctUsoEstado = Math.min(100 - pctRepassado, Math.round((rec.usoEstadualDireto / denom) * 100));
                return (
                  <div
                    key={r.id}
                    onClick={() => setSelectedId(r.id)}
                    className="card-surface p-4 cursor-pointer hover:border-slate-300 transition-colors space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-900">
                            {r.ano} · {r.codigo_emenda ?? r.numero_emenda}
                          </span>
                          <span className="badge bg-amber-50 text-amber-800 border border-amber-200 text-[10px]">
                            {r.tracking?.orgao_estadual || r.favorecido_principal_nome || 'Fundo / Órgão Estadual'}
                          </span>
                          {r.tracking?.instrumento_estadual && (
                            <span className="text-[11px] font-mono text-slate-500">
                              {r.tracking.instrumento_estadual}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 font-medium mt-1">
                          {r.tracking?.objeto_titulo || r.descricao || 'Objeto a detalhar'}
                        </p>
                      </div>

                      <div className="flex items-center gap-4 text-xs tabular shrink-0">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Pago ao Estado</span>
                          <strong className="text-slate-900">{formatCompactBRL(rec.basePagoUniao)}</strong>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
                        <div>
                          <span className="text-[10px] text-slate-400 block">Repassado Ponta</span>
                          <strong className="text-emerald-700">
                            {formatCompactBRL(rec.repassadoMunicipiosEntidades)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Ficou no Estado</span>
                          <strong
                            className={
                              rec.pendenteRepasseNoEstado > 0 ? 'text-brand-600' : 'text-slate-600'
                            }
                          >
                            {formatCompactBRL(rec.ficouNoEstadoTotal)}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Barra de progresso financeira Estado -> Municípios */}
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden flex">
                      <div
                        style={{ width: `${pctRepassado}%` }}
                        className="bg-emerald-500 h-full"
                        title="Repassado aos municípios/entidades"
                      />
                      <div
                        style={{ width: `${pctUsoEstado}%` }}
                        className="bg-sky-500 h-full"
                        title="Aplicado diretamente pelo Estado"
                      />
                    </div>

                    {(r.allocations?.length ?? 0) > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {r.allocations.map((a, idx) => (
                          <span
                            key={idx}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] ${
                              a.tipo_destinacao === 'ficou_governo_estado_pendente'
                                ? 'bg-brand-50 border-brand-200 text-brand-800'
                                : a.tipo_destinacao === 'ficou_governo_estado_uso_estadual'
                                  ? 'bg-sky-50 border-sky-200 text-sky-800'
                                  : 'bg-[#FAFAFA] border-[#E2E8F0] text-slate-700'
                            }`}
                          >
                            <strong>{a.municipality_name || 'Governo do Estado'}</strong>
                            {a.entidade_nome ? ` · ${a.entidade_nome}` : ''}:{' '}
                            <span className="tabular font-semibold">
                              {formatCompactBRL(num(a.valor_repassado_pago) || num(a.valor_indicado))}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-amber-700">
                        Clique para detalhar para qual(is) município(s)/entidade(s) o Estado repassou ou quanto ficou no Estado →
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================
          VISÃO 3: POR INSTITUIÇÃO / ENTIDADE BENEFICIADA
         ======================================================================== */}
      {activeView === 'entidades' && (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense text-xs">
              <thead>
                <tr>
                  <th>Instituição / Entidade / Órgão</th>
                  <th>Natureza</th>
                  <th>Município</th>
                  <th className="text-center">Emendas</th>
                  <th className="text-right">Total Destinado</th>
                  <th className="text-right">Pago / Recebido</th>
                  <th className="text-center">Entregas</th>
                  <th className="text-right">Extrato</th>
                </tr>
              </thead>
              <tbody>
                {entitiesSummary.map((ent) => (
                  <tr
                    key={ent.key}
                    onClick={() => {
                      setSearch(ent.nome);
                      setActiveView('emendas');
                    }}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td>
                      <p className="font-semibold text-slate-900">{ent.nome}</p>
                      {ent.cnpj && (
                        <p className="text-[10px] font-mono text-slate-400">CNPJ {ent.cnpj}</p>
                      )}
                    </td>
                    <td className="text-slate-600">{ent.tipoLabel}</td>
                    <td className="font-medium text-slate-700">{ent.municipio}</td>
                    <td className="text-center tabular">
                      {ent.emendasIds.size}
                      {ent.viaEstadoCount > 0 && (
                        <span className="block text-[10px] text-amber-700">
                          {ent.viaEstadoCount} via Estado
                        </span>
                      )}
                    </td>
                    <td className="text-right tabular font-medium">
                      {formatCompactBRL(ent.destinado)}
                    </td>
                    <td className="text-right tabular font-semibold text-emerald-700">
                      {formatCompactBRL(ent.pago)}
                    </td>
                    <td className="text-center tabular">{ent.entregues}</td>
                    <td className="text-right" onClick={(e) => e.stopPropagation()}>
                      {ent.stakeholderId ? (
                        <ExtratoPdfButton tipo="entidade" id={String(ent.stakeholderId)} compact />
                      ) : (
                        <span className="text-[10px] text-slate-300" title="Vincule a entidade a um cadastro para gerar o extrato">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================
          VISÃO 4: POR MUNICÍPIO (DIRETO PREFEITURA × ENTIDADES × VIA ESTADO)
         ======================================================================== */}
      {activeView === 'municipios' && (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-dense text-xs">
              <thead>
                <tr>
                  <th>Município</th>
                  <th className="text-center">Emendas</th>
                  <th className="text-right">Total Destinado</th>
                  <th className="text-right">Pago Prefeitura (Bloco A)</th>
                  <th className="text-right">Pago Entidades (Bloco B)</th>
                  <th className="text-right">Vindo via Gov. Estado</th>
                  <th>Entidades Contempladas</th>
                  <th className="text-right">Extrato</th>
                </tr>
              </thead>
              <tbody>
                {municipalitiesSummary.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Vincule municípios às emendas para visualizar o consolidado territorial.
                    </td>
                  </tr>
                ) : (
                  municipalitiesSummary.map((m) => (
                    <tr
                      key={m.ibge || m.municipio}
                      onClick={() => {
                        if (m.ibge) setMunIbge(m.ibge);
                        else setSearch(m.municipio);
                        setActiveView('emendas');
                      }}
                      className="cursor-pointer hover:bg-slate-50"
                    >
                      <td className="font-semibold text-slate-900">{m.municipio}</td>
                      <td className="text-center tabular">{m.emendasIds.size}</td>
                      <td className="text-right tabular font-medium">
                        {formatCompactBRL(m.destinadoTotal)}
                      </td>
                      <td className="text-right tabular text-sky-700 font-medium">
                        {formatCompactBRL(m.pagoPrefeituraBlocoA)}
                      </td>
                      <td className="text-right tabular text-violet-700 font-medium">
                        {formatCompactBRL(m.pagoEntidadesBlocoB)}
                      </td>
                      <td className="text-right tabular text-amber-700 font-medium">
                        {formatCompactBRL(m.vindoViaEstado)}
                      </td>
                      <td className="max-w-[260px] truncate text-slate-500">
                        {Array.from(m.entidadesNomes).join(', ') || 'Prefeitura / Fundo Municipal'}
                      </td>
                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        {m.ibge ? <ExtratoPdfButton tipo="municipio" id={m.ibge} compact /> : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Drawer Completo de Dossiê & Rastreamento */}
      {selected && (
        <TrackingDrawer
          key={selected.id}
          isAdmin={isAdmin}
          row={selected}
          stakeholders={stakeholders}
          municipalities={municipalities}
          demands={demands}
          onEntityCreated={(created) => setStakeholders((prev) => [...prev, created])}
          onClose={() => setSelectedId(null)}
          onSaved={(bundle, manualFin) => {
            setRows((rs) =>
              rs.map((r) =>
                r.id === selected.id
                  ? {
                      ...r,
                      ...(manualFin
                        ? {
                            orgao_orcamentario: manualFin.orgao_orcamentario ?? r.orgao_orcamentario,
                            valor_dotacao: manualFin.valor_dotacao ?? r.valor_dotacao,
                            valor_empenhado: manualFin.valor_empenhado ?? r.valor_empenhado,
                            valor_pago: manualFin.valor_pago ?? r.valor_pago,
                            valor_pago_total: manualFin.valor_pago ?? r.valor_pago_total,
                            descricao: bundle.tracking?.objeto_titulo || r.descricao,
                          }
                        : {}),
                      tracking: bundle.tracking,
                      allocations: bundle.allocations,
                    }
                  : r,
              ),
            );
          }}
        />
      )}

      {/* Importação .xlsx com pré-visualização (Etapa M4) */}
      {showImportXlsx && (
        <ImportPlanilhaModal
          onClose={() => setShowImportXlsx(false)}
          onImported={(msg) => {
            setShowImportXlsx(false);
            setBannerMsg({ type: 'ok', text: msg });
            window.location.reload();
          }}
        />
      )}

      {/* Modal de Nova Emenda / Indicação da Luizianne */}
      {showCreateModal && (
        <CreateEmendaModal
          municipalities={municipalities}
          stakeholders={stakeholders}
          onClose={() => setShowCreateModal(false)}
          onCreated={(createdRow) => {
            setRows((prev) => [createdRow, ...prev]);
            setShowCreateModal(false);
            setSelectedId(createdRow.id);
          }}
        />
      )}
    </div>
  );
}

/* ============================================================================
   MODAL: CADASTRAR NOVA EMENDA / INDICAÇÃO DA LUIZIANNE
   ============================================================================ */
function CreateEmendaModal({
  municipalities,
  stakeholders,
  onClose,
  onCreated,
}: {
  municipalities: Props['municipalities'];
  stakeholders: StakeholderItem[];
  onClose: () => void;
  onCreated: (row: EmendaRow) => void;
}) {
  const [ano, setAno] = useState(String(new Date().getFullYear()));
  const [codigo, setCodigo] = useState('');
  const [oficio, setOficio] = useState('');
  const [autoria, setAutoria] = useState('individual_luizianne');
  const [modalidade, setModalidade] = useState('individual');
  const [rota, setRota] = useState('direto_municipio');
  const [orgaoEstadual, setOrgaoEstadual] = useState('');
  const [orgaoFederal, setOrgaoFederal] = useState('');
  const [sector, setSector] = useState('saude');
  const [titulo, setTitulo] = useState('');
  const [detalhado, setDetalhado] = useState('');
  const [valorLuizianne, setValorLuizianne] = useState('');
  const [valorPago, setValorPago] = useState('');
  const [munIbge, setMunIbge] = useState('');
  const [stakeholderId, setStakeholderId] = useState('');
  const [entidadeNome, setEntidadeNome] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const val = Number(valorLuizianne.replace(/[R$\s.]/g, '').replace(',', '.'));
    const pg = valorPago ? Number(valorPago.replace(/[R$\s.]/g, '').replace(',', '.')) : 0;

    if (!Number.isFinite(val) || val <= 0) {
      setError('Informe o valor destinado/apoiado pela Luizianne.');
      return;
    }

    startTransition(async () => {
      try {
        const stk = stakeholderId ? stakeholders.find((s) => String(s.id) === stakeholderId) : null;
        const hasTarget = Boolean(munIbge || stakeholderId || entidadeNome.trim());
        const created = await createManualEmendaAction({
          ano: Number(ano),
          codigo_emenda: codigo || null,
          numero_oficio_indicacao: oficio || null,
          autoria_vinculo: autoria,
          modalidade,
          sector,
          orgao_orcamentario: orgaoFederal || null,
          objeto_titulo: titulo,
          objeto_detalhado: detalhado || null,
          rota_recurso: rota,
          orgao_estadual: rota === 'via_governo_estado' ? orgaoEstadual || null : null,
          valor_cota_luizianne: val,
          valor_empenhado: pg > 0 ? pg : 0,
          valor_pago: pg > 0 ? pg : 0,
          allocations: hasTarget
            ? [
                {
                  tipo_destinacao:
                    stk?.type === 'prefeitura' || (!stk && !entidadeNome.trim())
                      ? 'repasse_municipio'
                      : 'repasse_entidade',
                  municipality_ibge: munIbge || stk?.municipality_ibge || null,
                  stakeholder_id: stk?.id ?? null,
                  entidade_nome: entidadeNome.trim() || stk?.name || null,
                  valor_indicado: val,
                  valor_repassado_pago: rota === 'via_governo_estado' ? 0 : pg,
                },
              ]
            : [],
        });
        onCreated(created as EmendaRow);
      } catch (err: any) {
        setError(err?.message ?? 'Erro ao cadastrar emenda.');
      }
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-xl border border-[#E2E8F0] shadow-popover max-h-[92vh] overflow-y-auto p-5 sm:p-6 text-xs space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Nova Emenda / Indicação da Luizianne
            </h2>
            <p className="text-[11px] text-slate-500">
              Cadastre emendas individuais, PIX ou cotas apoiadas por ela em Emendas de Bancada/Comissão
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Ano *</label>
              <input
                type="number"
                min={2015}
                max={2035}
                value={ano}
                onChange={(e) => setAno(e.target.value)}
                required
                className="input text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Código Emenda (opcional)</label>
              <input
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                placeholder="Ex: 202537300001"
                className="input text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nº Ofício de Indicação</label>
              <input
                value={oficio}
                onChange={(e) => setOficio(e.target.value)}
                placeholder="Ex: Of. 042/2026"
                className="input text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Vínculo com a Luizianne *</label>
              <select
                value={autoria}
                onChange={(e) => {
                  setAutoria(e.target.value);
                  if (e.target.value === 'bancada_apoiada_luizianne') setModalidade('bancada');
                  else if (e.target.value === 'comissao_apoiada_luizianne') setModalidade('comissao');
                }}
                className="input text-xs"
              >
                {AUTORIA_OPTIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Rota do Recurso *</label>
              <select value={rota} onChange={(e) => setRota(e.target.value)} className="input text-xs">
                {ROTA_OPTIONS.filter((r) => r.value !== 'a_definir').map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {rota === 'via_governo_estado' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Qual Órgão / Fundo do Governo do Estado recebe como ponte?
              </label>
              <input
                list="orgaos-estaduais-list"
                value={orgaoEstadual}
                onChange={(e) => setOrgaoEstadual(e.target.value)}
                placeholder="Ex: SESA — Fundo Estadual de Saúde do Ceará"
                className="input text-xs"
              />
              <datalist id="orgaos-estaduais-list">
                {ORGAOS_ESTADUAIS_SUGESTOES.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Descrição Clara do Objeto (o que será feito/comprado) *
            </label>
            <input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              required
              placeholder="Ex: Reforma da Maternidade e compra de equipamentos hospitalares"
              className="input text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Valor da Luizianne (R$) *
              </label>
              <input
                value={valorLuizianne}
                onChange={(e) => setValorLuizianne(e.target.value)}
                placeholder="Ex: 1500000"
                required
                className="input text-xs tabular"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Já Pago pela União (R$)</label>
              <input
                value={valorPago}
                onChange={(e) => setValorPago(e.target.value)}
                placeholder="0"
                className="input text-xs tabular"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Área / Setor</label>
              <select value={sector} onChange={(e) => setSector(e.target.value)} className="input text-xs">
                {SECTORS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-[#E2E8F0]">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Município Beneficiado (1º destino)</label>
              <select value={munIbge} onChange={(e) => setMunIbge(e.target.value)} className="input text-xs">
                <option value="">Selecionar (ou desmembrar depois)…</option>
                {municipalities.map((m) => (
                  <option key={m.ibge_code} value={m.ibge_code}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Instituição / Entidade / Prefeitura</label>
              <select
                value={stakeholderId}
                onChange={(e) => setStakeholderId(e.target.value)}
                className="input text-xs"
              >
                <option value="">Ou digite o nome abaixo…</option>
                {stakeholders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.type === 'prefeitura' ? '[Pref.] ' : '[Ent.] '}
                    {s.short_name || s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!stakeholderId && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Nome da Instituição / Entidade (se não listada)
                </label>
                <input
                  value={entidadeNome}
                  onChange={(e) => setEntidadeNome(e.target.value)}
                  placeholder="Ex: Associação Beneficente / Hospital..."
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Ministério / Órgão Federal</label>
                <input
                  value={orgaoFederal}
                  onChange={(e) => setOrgaoFederal(e.target.value)}
                  placeholder="Ex: Ministério da Saúde"
                  className="input text-xs"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">Detalhamento complementar</label>
            <textarea
              rows={2}
              value={detalhado}
              onChange={(e) => setDetalhado(e.target.value)}
              placeholder="Detalhes do convênio, equipamentos, comunidade atendida…"
              className="input text-xs resize-none"
            />
          </div>

          {error && (
            <p className="text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button type="button" onClick={onClose} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button type="submit" disabled={pending} className="btn-primary text-xs">
              {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Criar e Abrir Dossiê'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ============================================================================
   DRAWER LATERAL: DOSSIÊ COMPLETO DA EMENDA (ROTA + ESTADO + ENTIDADES 1->N)
   ============================================================================ */
function TrackingDrawer({
  isAdmin,
  row,
  stakeholders,
  municipalities,
  demands,
  onEntityCreated,
  onClose,
  onSaved,
}: {
  isAdmin: boolean;
  row: EmendaRow;
  stakeholders: StakeholderItem[];
  municipalities: Props['municipalities'];
  demands: Props['demands'];
  onEntityCreated: (s: StakeholderItem) => void;
  onClose: () => void;
  onSaved: (
    bundle: { tracking: any; allocations: AllocationRow[] },
    manualFin?: {
      orgao_orcamentario?: string | null;
      valor_dotacao?: number | null;
      valor_empenhado?: number | null;
      valor_pago?: number | null;
    },
  ) => void;
}) {
  const t = row.tracking ?? {};
  const isManual = row.source_origin === 'gabinete_manual' || row.source_origin === 'planilha_gabinete';

  const [autoria, setAutoria] = useState<string>(t.autoria_vinculo ?? 'individual_luizianne');
  const [valorCota, setValorCota] = useState<string>(
    t.valor_cota_luizianne != null ? String(t.valor_cota_luizianne) : String(num(row.valor_dotacao) || ''),
  );
  const [oficio, setOficio] = useState<string>(t.numero_oficio_indicacao ?? '');
  const [objetoTitulo, setObjetoTitulo] = useState<string>(t.objeto_titulo ?? row.descricao ?? '');
  const [objetoDetalhado, setObjetoDetalhado] = useState<string>(t.objeto_detalhado ?? '');

  const [rota, setRota] = useState<string>(inferRota(row));
  const [orgaoEstadual, setOrgaoEstadual] = useState<string>(
    t.orgao_estadual ?? (inferRota(row) === 'via_governo_estado' ? row.favorecido_principal_nome ?? '' : ''),
  );
  const [instrumentoEstadual, setInstrumentoEstadual] = useState<string>(t.instrumento_estadual ?? '');

  const [stage, setStage] = useState<string>(t.execution_stage ?? 'aguardando_plano');
  const [modalidade, setModalidade] = useState<string>(t.modalidade ?? inferModalidade(row.tipo_emenda));
  const [sector, setSector] = useState<string>(t.sector ?? '');
  const [originDemand, setOriginDemand] = useState<string>(
    t.origin_demand_id ? String(t.origin_demand_id) : '',
  );
  const [bottleneck, setBottleneck] = useState<string>(t.bottleneck_reason ?? '');
  const [delivery, setDelivery] = useState<string>(t.delivery_description ?? '');
  const [deliveredAt, setDeliveredAt] = useState<string>(
    t.delivered_at ? String(t.delivered_at).slice(0, 10) : '',
  );
  const [evidence, setEvidence] = useState<string[]>(t.evidence_urls ?? []);
  const [notes, setNotes] = useState<string>(t.tracking_notes ?? '');
  const [confNotes, setConfNotes] = useState<string>(t.confidential_notes ?? '');

  // Campos financeiros editáveis para emendas cadastradas manualmente
  const [manOrgao, setManOrgao] = useState<string>(row.orgao_orcamentario ?? '');
  const [manEmpenhado, setManEmpenhado] = useState<string>(String(num(row.valor_empenhado) || 0));
  const [manPago, setManPago] = useState<string>(String(pagoTotalOf(row) || 0));

  // Grade 1 -> N de Destinações (Município / Entidade / Saldo no Estado)
  const [allocations, setAllocations] = useState<AllocationRow[]>(() => {
    if (row.allocations && row.allocations.length > 0) {
      return row.allocations;
    }
    if (t.stakeholder_id || t.real_municipality_ibge) {
      return [
        {
          tipo_destinacao: 'repasse_entidade',
          municipality_ibge: t.real_municipality_ibge ?? '',
          stakeholder_id: t.stakeholder_id ?? null,
          valor_indicado: num(t.valor_cota_luizianne) || num(row.valor_dotacao),
          valor_repassado_pago: pagoTotalOf(row),
          execution_stage: t.execution_stage ?? 'aguardando_plano',
        },
      ];
    }
    return [];
  });

  // Mini-formulário inline p/ cadastrar nova Instituição/Entidade sem sair do Drawer
  const [showQuickEntity, setShowQuickEntity] = useState(false);
  const [qeName, setQeName] = useState('');
  const [qeCnpj, setQeCnpj] = useState('');
  const [qeKind, setQeKind] = useState('hospital_santa_casa');
  const [qeMun, setQeMun] = useState('');
  const [qeLoading, setQeLoading] = useState(false);

  const [showDocs, setShowDocs] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();

  // Conciliação ao vivo no Drawer
  const livePagoUniao = isManual ? num(manPago) : pagoTotalOf(row);
  const liveDestinado = num(valorCota) || num(row.valor_dotacao);
  const liveRepassadoPonta = allocations
    .filter((a) => !a.tipo_destinacao.startsWith('ficou_governo_estado'))
    .reduce((acc, a) => acc + num(a.valor_repassado_pago), 0);
  const liveFicouEstadoLancado = allocations
    .filter((a) => a.tipo_destinacao.startsWith('ficou_governo_estado'))
    .reduce((acc, a) => acc + (num(a.valor_repassado_pago) || num(a.valor_indicado)), 0);
  const liveSaldoSemDestinoSobrePago = Math.max(
    0,
    Number((livePagoUniao - liveRepassadoPonta - liveFicouEstadoLancado).toFixed(2)),
  );

  function addAllocation(presetKind = 'repasse_entidade', presetVal?: number) {
    setAllocations((prev) => [
      ...prev,
      {
        tipo_destinacao: presetKind,
        municipality_ibge: '',
        stakeholder_id: null,
        entidade_nome: presetKind.startsWith('ficou_governo_estado')
          ? orgaoEstadual || 'Governo do Estado do Ceará'
          : '',
        entidade_cnpj: '',
        entidade_tipo: presetKind.startsWith('ficou_governo_estado')
          ? 'secretaria_estadual'
          : 'hospital_santa_casa',
        objeto_especifico: '',
        valor_indicado: presetVal ?? (prev.length === 0 ? liveDestinado : 0),
        valor_repassado_pago:
          presetVal ??
          (prev.length === 0 && rota !== 'via_governo_estado' ? livePagoUniao : 0),
        data_repasse: '',
        documento_repasse: '',
        execution_stage:
          presetKind === 'ficou_governo_estado_pendente'
            ? 'no_estado_aguardando_repasse'
            : stage,
      },
    ]);
  }

  function patchAlloc(index: number, patch: Partial<AllocationRow>) {
    setAllocations((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function removeAlloc(index: number) {
    setAllocations((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleCreateQuickEntity(e: React.FormEvent) {
    e.preventDefault();
    if (!qeName.trim()) return;
    setQeLoading(true);
    setError('');
    try {
      const created = await createQuickEntityAction({
        name: qeName.trim(),
        entity_kind: qeKind,
        cnpj: qeCnpj || null,
        municipality_ibge: qeMun || null,
      });
      onEntityCreated(created);
      if (allocations.length > 0) {
        patchAlloc(allocations.length - 1, {
          stakeholder_id: created.id,
          entidade_nome: created.name,
          entidade_cnpj: created.cnpj ?? '',
          entidade_tipo: qeKind,
          municipality_ibge: created.municipality_ibge ?? qeMun,
        });
      }
      setShowQuickEntity(false);
      setQeName('');
      setQeCnpj('');
    } catch (err: any) {
      setError(err?.message ?? 'Falha ao cadastrar entidade.');
    } finally {
      setQeLoading(false);
    }
  }

  async function handleUpload(file: File) {
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const url = await uploadEmendaEvidenceAction(fd);
      setEvidence((e) => [...e, url]);
    } catch (e: any) {
      setError(e?.message ?? 'Falha no envio.');
    } finally {
      setUploading(false);
    }
  }

  function save() {
    setError('');
    startTransition(async () => {
      try {
        const manualFin = isManual
          ? {
              orgao_orcamentario: manOrgao || null,
              valor_dotacao: num(valorCota) || num(row.valor_dotacao),
              valor_empenhado: num(manEmpenhado),
              valor_pago: num(manPago),
            }
          : undefined;

        const allocPayload: EmendaAllocationInput[] = allocations.map((a) => ({
          tipo_destinacao: a.tipo_destinacao,
          municipality_ibge: a.municipality_ibge || null,
          stakeholder_id: a.stakeholder_id ? Number(a.stakeholder_id) : null,
          entidade_nome: a.entidade_nome || null,
          entidade_cnpj: a.entidade_cnpj || null,
          entidade_tipo: a.entidade_tipo || null,
          objeto_especifico: a.objeto_especifico || null,
          sector: sector || null,
          valor_indicado: num(a.valor_indicado),
          valor_empenhado: num(a.valor_empenhado) || null,
          valor_repassado_pago: num(a.valor_repassado_pago),
          data_repasse: a.data_repasse || null,
          documento_repasse: a.documento_repasse || null,
          execution_stage: a.execution_stage || stage,
          bottleneck_reason: a.bottleneck_reason || null,
          delivery_description: a.delivery_description || null,
          delivered_at: a.delivered_at || null,
          origin_demand_id: a.origin_demand_id ? Number(a.origin_demand_id) : null,
        }));

        const savedBundle = await upsertEmendaTrackingAction({
          emenda_id: row.id,
          codigo_emenda: row.codigo_emenda,
          autoria_vinculo: autoria,
          valor_cota_luizianne: num(valorCota) || null,
          objeto_titulo: objetoTitulo || null,
          objeto_detalhado: objetoDetalhado || null,
          rota_recurso: rota,
          orgao_estadual: rota === 'via_governo_estado' ? orgaoEstadual || null : null,
          instrumento_estadual: rota === 'via_governo_estado' ? instrumentoEstadual || null : null,
          sector: sector || null,
          modalidade: modalidade || null,
          origin_demand_id: originDemand ? Number(originDemand) : null,
          execution_stage: stage,
          bottleneck_reason:
            stage === 'travado_pendencia' || stage === 'no_estado_aguardando_repasse'
              ? bottleneck
              : null,
          delivery_description: delivery || null,
          delivered_at: deliveredAt || null,
          evidence_urls: evidence,
          tracking_notes: notes || null,
          confidential_notes: isAdmin ? confNotes || null : undefined,
          allocations: allocPayload,
          manual_financials: manualFin,
        });

        onSaved(savedBundle, manualFin);
        onClose();
      } catch (e: any) {
        setError(e?.message ?? 'Erro ao salvar rastreamento.');
      }
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white h-full border-l border-[#E2E8F0] shadow-popover overflow-y-auto p-5 sm:p-6 space-y-5 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho do Dossiê */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="section-label">
                {row.ano} · {row.codigo_emenda ?? row.numero_emenda ?? `#${row.id}`}
              </span>
              {row.codigo_emenda && !row.codigo_emenda.startsWith('LUIZ-') && (
                <a
                  href={`https://portaldatransparencia.gov.br/emendas/consulta?palavraChave=${encodeURIComponent(row.codigo_emenda)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:underline"
                >
                  <ExternalLink className="w-3 h-3" /> Portal da Transparência
                </a>
              )}
            </div>
            <h2 className="text-base font-bold text-slate-900 leading-snug">
              {objetoTitulo || row.descricao || row.descricao_funcao || 'Emenda Parlamentar'}
            </h2>
            <p className="text-slate-500 tabular">
              Destinado <strong>{formatCompactBRL(liveDestinado)}</strong> · Empenhado{' '}
              <strong>{formatCompactBRL(isManual ? num(manEmpenhado) : num(row.valor_empenhado))}</strong> · Pago Total{' '}
              <strong className="text-emerald-700">{formatCompactBRL(livePagoUniao)}</strong>
              {num(row.valor_resto_pago) > 0 && (
                <span className="text-slate-400">
                  {' '}
                  (sendo {formatCompactBRL(num(row.valor_resto_pago))} em Restos a Pagar)
                </span>
              )}
            </p>
            {(row.favorecido_principal_nome || row.orgao_orcamentario) && (
              <p className="text-[11px] text-slate-500">
                {row.orgao_orcamentario ? `${row.orgao_orcamentario} · ` : ''}
                {row.favorecido_principal_nome
                  ? `Favorecido Federal: ${row.favorecido_principal_nome}${row.favorecido_principal_cnpj ? ` (${row.favorecido_principal_cnpj})` : ''}`
                  : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* E4 — Trilha de 6 marcos */}
        <EmendaTimelineTrail emendaId={row.id} />

        {/* M2 — Radar Anti-Perda: checklist de impedimentos + cobrança */}
        <EmendaChecklistImpedimentos
          emendaId={row.id}
          initialChecklist={t.impedimento_checklist ?? null}
          initialPrazo={t.prazo_regularizacao ?? null}
          initialObservacao={t.checklist_observacao ?? null}
        />

        {/* M3 — Parcelas do repasse estadual */}
        {rota === 'via_governo_estado' && (
          <EmendaParcelasEstado emendaId={row.id} valorEntrouEstado={livePagoUniao} />
        )}

        {/* E3 — Campos de Saúde */}
        {(sector === 'saude' || allocations.some((a) => a.sector === 'saude')) && (
          <EmendaSaudeCampos
            emendaId={row.id}
            initialSubclasse={t.saude_subclasse ?? null}
            initialCnes={t.cnes ?? null}
            initialPortaria={t.portaria_gm_ms ?? null}
          />
        )}

        {/* Documentos Oficiais da CGU (Notas de Empenho / Ordens Bancárias) */}
        {row.documentos && row.documentos.length > 0 && (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FAFAFA] p-3 space-y-2">
            <button
              type="button"
              onClick={() => setShowDocs((v) => !v)}
              className="w-full flex items-center justify-between font-semibold text-slate-800"
            >
              <span>
                Documentos Federais & Favorecidos CNPJ ({row.documentos.length})
              </span>
              <span className="text-brand-700 text-[11px]">{showDocs ? 'Ocultar' : 'Ver NEs e OBs'}</span>
            </button>
            {showDocs && (
              <div className="max-h-44 overflow-y-auto space-y-1.5 pt-1 border-t border-[#E2E8F0]">
                {row.documentos.map((d) => (
                  <div
                    key={d.id}
                    className="bg-white rounded border border-[#E2E8F0] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 truncate">
                        {d.fase.toUpperCase()} · {d.codigo_documento}{' '}
                        {d.data_documento ? `(${d.data_documento.split('-').reverse().join('/')})` : ''}
                      </p>
                      <p className="text-slate-500 truncate">
                        {d.nome_favorecido || '—'}{' '}
                        {d.cnpj_favorecido ? `· CNPJ ${d.cnpj_favorecido}` : ''}
                      </p>
                    </div>
                    <span className="tabular font-semibold text-slate-900 shrink-0">
                      {formatCompactBRL(num(d.valor))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* BLOCO 1: ORIGEM LUIZIANNE & DESCRIÇÃO CLARA DO OBJETO */}
        <div className="space-y-3 border-b border-[#E2E8F0] pb-4">
          <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
            1. Origem na Luizianne & Descrição do Objeto
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">
                Como este recurso nasceu / foi apoiado pela Luizianne
              </label>
              <select
                value={autoria}
                onChange={(e) => setAutoria(e.target.value)}
                className="input text-xs w-full"
              >
                {AUTORIA_OPTIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Valor da Cota Luizianne (R$)
              </label>
              <input
                type="number"
                step="0.01"
                value={valorCota}
                onChange={(e) => setValorCota(e.target.value)}
                className="input text-xs tabular w-full"
              />
            </div>
          </div>

          {isManual && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[#FAFAFA] p-2.5 rounded-lg border border-[#E2E8F0]">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Ministério / Órgão</label>
                <input
                  value={manOrgao}
                  onChange={(e) => setManOrgao(e.target.value)}
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Empenhado (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={manEmpenhado}
                  onChange={(e) => setManEmpenhado(e.target.value)}
                  className="input text-xs tabular"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Pago pela União (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={manPago}
                  onChange={(e) => setManPago(e.target.value)}
                  className="input text-xs tabular"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Título / Objeto Claro (o que aparece na tabela)
            </label>
            <input
              value={objetoTitulo}
              onChange={(e) => setObjetoTitulo(e.target.value)}
              placeholder="Ex: Custeio MAC da Santa Casa de Sobral + 1 Ambulância"
              className="input text-xs w-full"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Modalidade</label>
              <select
                value={modalidade}
                onChange={(e) => setModalidade(e.target.value)}
                className="input text-xs w-full"
              >
                {MODALIDADES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Área / Setor</label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="input text-xs w-full"
              >
                <option value="">Selecionar…</option>
                {SECTORS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nº Ofício Indicação</label>
              <input
                value={oficio}
                onChange={(e) => setOficio(e.target.value)}
                placeholder="Ex: Of. 018/2025"
                className="input text-xs w-full"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Descrição detalhada do objeto e finalidade
            </label>
            <textarea
              rows={2}
              value={objetoDetalhado}
              onChange={(e) => setObjetoDetalhado(e.target.value)}
              placeholder="Descreva os equipamentos, obra, meta física ou serviço que essa emenda financia…"
              className="input text-xs w-full resize-none"
            />
          </div>
        </div>

        {/* BLOCO 2: ROTA DO RECURSO & PONTE VIA GOVERNO DO ESTADO */}
        <div className="space-y-3 border-b border-[#E2E8F0] pb-4">
          <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
            2. Rota do Recurso (Direto × Via Governo do Estado)
          </h3>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Por qual caminho a Luizianne enviou o recurso?
            </label>
            <select
              value={rota}
              onChange={(e) => setRota(e.target.value)}
              className="input text-xs w-full font-medium"
            >
              {ROTA_OPTIONS.map((ro) => (
                <option key={ro.value} value={ro.value}>
                  {ro.label}
                </option>
              ))}
            </select>
          </div>

          {rota === 'via_governo_estado' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-800 mb-1">
                    Secretaria / Fundo Estadual Intermediário
                  </label>
                  <input
                    list="orgaos-estaduais-drawer"
                    value={orgaoEstadual}
                    onChange={(e) => setOrgaoEstadual(e.target.value)}
                    placeholder="Ex: SESA — Fundo Estadual de Saúde"
                    className="input text-xs bg-white"
                  />
                  <datalist id="orgaos-estaduais-drawer">
                    {ORGAOS_ESTADUAIS_SUGESTOES.map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-medium text-slate-800 mb-1">
                    Nº MAPP / Portaria / Convênio Estadual
                  </label>
                  <input
                    value={instrumentoEstadual}
                    onChange={(e) => setInstrumentoEstadual(e.target.value)}
                    placeholder="Ex: MAPP 4120 / Portaria SESA..."
                    className="input text-xs bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-white rounded-lg border border-amber-200 p-2.5 text-center tabular">
                <div>
                  <span className="text-[10px] text-slate-500 block">Pago ao Estado</span>
                  <strong className="text-slate-900">{formatCompactBRL(livePagoUniao)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Repassado Ponta</span>
                  <strong className="text-emerald-700">{formatCompactBRL(liveRepassadoPonta)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Saldo s/ Repasse</span>
                  <strong
                    className={
                      liveSaldoSemDestinoSobrePago > 0 ? 'text-brand-600' : 'text-slate-600'
                    }
                  >
                    {formatCompactBRL(liveSaldoSemDestinoSobrePago + liveFicouEstadoLancado)}
                  </strong>
                </div>
              </div>

              {liveSaldoSemDestinoSobrePago > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900">
                  <span>
                    Há <strong>{formatCompactBRL(liveSaldoSemDestinoSobrePago)}</strong> pagos ao Estado ainda não alocados em repasses abaixo.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        addAllocation('ficou_governo_estado_pendente', liveSaldoSemDestinoSobrePago)
                      }
                      className="btn-secondary text-[11px] py-1 px-2 bg-white"
                    >
                      Marcar como Pendente no Estado
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addAllocation('ficou_governo_estado_uso_estadual', liveSaldoSemDestinoSobrePago)
                      }
                      className="btn-secondary text-[11px] py-1 px-2 bg-white"
                    >
                      Ficou p/ Uso Estadual
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* BLOCO 3: DESTINAÇÕES POR MUNICÍPIO, ENTIDADE & SALDO NO ESTADO (1 -> N) */}
        <div className="space-y-3 border-b border-[#E2E8F0] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
                3. Destinações: Qual Município & Qual Instituição/Entidade ({allocations.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Registre 1 ou mais destinos (prefeituras, hospitais, entidades ou valor retido no Estado)
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowQuickEntity((v) => !v)}
                className="btn-secondary text-[11px] py-1 px-2.5"
              >
                <Building2 className="w-3 h-3" /> + Nova Entidade
              </button>
              <button
                type="button"
                onClick={() => addAllocation('repasse_entidade')}
                className="btn-primary text-[11px] py-1 px-2.5"
              >
                <Plus className="w-3 h-3" /> Adicionar Destino
              </button>
            </div>
          </div>

          {showQuickEntity && (
            <form
              onSubmit={handleCreateQuickEntity}
              className="rounded-lg border border-[#E2E8F0] bg-[#FAFAFA] p-3 space-y-2.5"
            >
              <p className="font-semibold text-slate-800">
                Cadastrar Nova Instituição / Entidade no Sistema
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  value={qeName}
                  onChange={(e) => setQeName(e.target.value)}
                  placeholder="Nome da Entidade / Hospital / OSC *"
                  required
                  className="input text-xs bg-white"
                />
                <input
                  value={qeCnpj}
                  onChange={(e) => setQeCnpj(e.target.value)}
                  placeholder="CNPJ (opcional)"
                  className="input text-xs bg-white font-mono"
                />
                <select
                  value={qeKind}
                  onChange={(e) => setQeKind(e.target.value)}
                  className="input text-xs bg-white"
                >
                  {ENTITY_TYPE_OPTIONS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
                <select
                  value={qeMun}
                  onChange={(e) => setQeMun(e.target.value)}
                  className="input text-xs bg-white"
                >
                  <option value="">Município da Entidade…</option>
                  {municipalities.map((m) => (
                    <option key={m.ibge_code} value={m.ibge_code}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickEntity(false)}
                  className="btn-secondary text-xs py-1 px-2.5"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={qeLoading} className="btn-primary text-xs py-1 px-3">
                  {qeLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Salvar Entidade'}
                </button>
              </div>
            </form>
          )}

          {allocations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E2E8F0] p-4 text-center text-slate-500">
              Nenhum destino específico vinculado ainda. Clique em <strong>+ Adicionar Destino</strong> para informar qual Município e qual Instituição/Entidade receberam o recurso.
            </div>
          ) : (
            <div className="space-y-3">
              {allocations.map((a, idx) => {
                const isStateRetention = a.tipo_destinacao.startsWith('ficou_governo_estado');
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#E2E8F0] bg-[#FAFAFA] p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={a.tipo_destinacao}
                        onChange={(e) => patchAlloc(idx, { tipo_destinacao: e.target.value })}
                        className="input text-xs bg-white font-semibold flex-1"
                      >
                        {DEST_KIND_OPTIONS.map((dk) => (
                          <option key={dk.value} value={dk.value}>
                            {dk.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeAlloc(idx)}
                        className="p-1.5 text-slate-400 hover:text-brand-600"
                        title="Remover destino"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {!isStateRetention && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                            Município Beneficiado
                          </label>
                          <select
                            value={a.municipality_ibge ?? ''}
                            onChange={(e) => patchAlloc(idx, { municipality_ibge: e.target.value })}
                            className="input text-xs bg-white"
                          >
                            <option value="">Selecionar município…</option>
                            {municipalities.map((m) => (
                              <option key={m.ibge_code} value={m.ibge_code}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                            Instituição / Entidade Cadastrada
                          </label>
                          <select
                            value={a.stakeholder_id ? String(a.stakeholder_id) : ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              const stk = stakeholders.find((x) => String(x.id) === val);
                              patchAlloc(idx, {
                                stakeholder_id: stk?.id ?? null,
                                entidade_nome: stk ? stk.name : a.entidade_nome,
                                entidade_cnpj: stk?.cnpj ?? a.entidade_cnpj,
                                municipality_ibge: a.municipality_ibge || stk?.municipality_ibge || '',
                              });
                            }}
                            className="input text-xs bg-white"
                          >
                            <option value="">Escolher do cadastro (ou digitar abaixo)…</option>
                            {stakeholders
                              .filter(
                                (s) =>
                                  !a.municipality_ibge ||
                                  !s.municipality_ibge ||
                                  s.municipality_ibge === a.municipality_ibge,
                              )
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.type === 'prefeitura' ? '[Pref.] ' : '[Ent.] '}
                                  {s.short_name || s.name}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          Nome Exato da Instituição / Entidade / Fundo
                        </label>
                        <input
                          value={a.entidade_nome ?? ''}
                          onChange={(e) => patchAlloc(idx, { entidade_nome: e.target.value })}
                          placeholder="Ex: Santa Casa de Sobral / Fundo Municipal de Saúde..."
                          className="input text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          CNPJ (opcional)
                        </label>
                        <input
                          value={a.entidade_cnpj ?? ''}
                          onChange={(e) => patchAlloc(idx, { entidade_cnpj: e.target.value })}
                          placeholder="00.000.000/0001-00"
                          className="input text-xs bg-white font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          Valor Indicado (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={a.valor_indicado ?? ''}
                          onChange={(e) =>
                            patchAlloc(idx, { valor_indicado: e.target.value === '' ? null : Number(e.target.value) })
                          }
                          className="input text-xs bg-white tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          {isStateRetention ? 'Valor no Estado (R$)' : 'Já Repassado / Pago (R$)'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={a.valor_repassado_pago ?? ''}
                          onChange={(e) =>
                            patchAlloc(idx, {
                              valor_repassado_pago: e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="input text-xs bg-white tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                          Etapa desta fatia
                        </label>
                        <select
                          value={a.execution_stage ?? stage}
                          onChange={(e) => patchAlloc(idx, { execution_stage: e.target.value })}
                          className="input text-xs bg-white"
                        >
                          {STAGES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <input
                          value={a.objeto_especifico ?? ''}
                          onChange={(e) => patchAlloc(idx, { objeto_especifico: e.target.value })}
                          placeholder="O que esta entidade/município recebe especificamente (ex: 1 ambulância, reforma...)"
                          className="input text-xs bg-white"
                        />
                      </div>
                      <div>
                        <input
                          value={a.documento_repasse ?? ''}
                          onChange={(e) => patchAlloc(idx, { documento_repasse: e.target.value })}
                          placeholder="Nº OB / Portaria / MAPP"
                          className="input text-xs bg-white font-mono"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* BLOCO 4: SITUAÇÃO GERAL NA PONTA, EVIDÊNCIAS & NOTAS */}
        <div className="space-y-3">
          <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
            4. Situação Geral na Ponta, Demanda & Evidências
          </h3>

          <div className="flex flex-wrap gap-1.5">
            {STAGES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => setStage(s.value)}
                className={`px-2.5 py-1 rounded-full border font-medium ${
                  stage === s.value
                    ? s.style + ' ring-2 ring-offset-1 ring-slate-300'
                    : 'bg-white text-slate-500 border-[#E2E8F0]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {(stage === 'travado_pendencia' || stage === 'no_estado_aguardando_repasse') && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Motivo da pendência / O que falta para liberar ou repassar
              </label>
              <textarea
                value={bottleneck}
                onChange={(e) => setBottleneck(e.target.value)}
                rows={2}
                className="input w-full text-xs resize-none"
                placeholder="Ex: aguardando publicação de portaria da SESA / plano de trabalho da entidade…"
              />
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">Demanda do gabinete que originou a emenda</label>
            <select
              value={originDemand}
              onChange={(e) => setOriginDemand(e.target.value)}
              className="input w-full text-xs"
            >
              <option value="">Sem demanda vinculada</option>
              {demands.slice(0, 250).map((d) => (
                <option key={d.id} value={d.id}>
                  #{d.id} · {d.title.slice(0, 75)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Resumo do que já foi entregue na ponta</label>
              <textarea
                value={delivery}
                onChange={(e) => setDelivery(e.target.value)}
                rows={2}
                className="input w-full text-xs resize-none"
                placeholder="Ex: Equipamentos entregues e inaugurados em visita…"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Data da entrega</label>
              <input
                type="date"
                value={deliveredAt}
                onChange={(e) => setDeliveredAt(e.target.value)}
                className="input w-full text-xs"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700">
                Evidências privadas (ofício, portaria, OB, fotos da entrega)
              </span>
              <label className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline cursor-pointer">
                <Paperclip className="w-3.5 h-3.5" />
                {uploading ? 'Enviando…' : 'Anexar arquivo'}
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUpload(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {evidence.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {evidence.map((u, i) => (
                  <span
                    key={u}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAFAFA] border border-[#E2E8F0]"
                  >
                    <a
                      href={u}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-brand-700 font-medium"
                    >
                      Anexo {i + 1}
                    </a>
                    <button
                      type="button"
                      onClick={() => setEvidence((e) => e.filter((x) => x !== u))}
                      className="text-slate-400 hover:text-brand-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Observações da assessoria</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="input w-full text-xs resize-none"
              />
            </div>
            {isAdmin && (
              <div>
                <label className="font-medium text-slate-700 mb-1 flex items-center gap-1">
                  <Lock className="w-3 h-3 text-amber-600" /> Nota reservada (somente Admin)
                </label>
                <textarea
                  value={confNotes}
                  onChange={(e) => setConfNotes(e.target.value)}
                  rows={2}
                  className="input w-full text-xs resize-none"
                />
              </div>
            )}
          </div>
        </div>

        {error && (
          <p className="flex items-center gap-1.5 text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
          <button type="button" onClick={onClose} className="btn-secondary text-xs py-2 px-4">
            Cancelar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="btn-primary text-xs py-2 px-5"
          >
            {pending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" /> Salvar Rastreamento
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
