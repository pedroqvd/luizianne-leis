// Tipos compartilhados da camada de dados "Emendas v3" (Etapas M2, M3, M4 e extras E1–E4).
// Consumidos pelas server actions em app/(app)/actions/emendas.ts e pela UI de /emendas.
// Regra inviolável: toda emenda retornada aqui é de autoria/apoio da Senadora Luizianne Lins.

export type RadarNivel = 'critico' | 'alto' | 'medio';

export interface ImpedimentoChecklist {
  cauc: boolean;
  planoTrabalho: boolean;
  projetoMandataria: boolean;
  licitacao: boolean;
  contaBancaria: boolean;
}

export const IMPEDIMENTO_CHECKLIST_LABELS: Record<keyof ImpedimentoChecklist, string> = {
  cauc: 'CAUC regular',
  planoTrabalho: 'Plano de trabalho aprovado',
  projetoMandataria: 'Projeto aceito pela mandatária (Caixa/BB)',
  licitacao: 'Licitação concluída',
  contaBancaria: 'Conta bancária específica aberta',
};

export const EMPTY_IMPEDIMENTO_CHECKLIST: ImpedimentoChecklist = {
  cauc: false,
  planoTrabalho: false,
  projetoMandataria: false,
  licitacao: false,
  contaBancaria: false,
};

export interface RadarItem {
  emendaId: string;
  codigoEmenda: string | null;
  ano: number;
  objeto: string | null;
  municipio: string | null;
  destinatario: string | null;
  valorIndicado: number;
  valorEmpenhado: number;
  valorPago: number;
  valorRapInscrito: number;
  valorRapCancelado: number;
  nivel: RadarNivel;
  motivos: string[];
  diasParaPrazo: number | null;
  prazoRegularizacao: string | null;
  checklist: ImpedimentoChecklist;
  checklistPendentes: string[];
  checklistObservacao: string | null;
  executionStage: string | null;
}

export interface RepasseParcela {
  id: string;
  emendaId: string;
  destinoId: string | null;
  destinoNome: string | null;
  municipioIbge: string | null;
  numeroParcela: number;
  valor: number;
  dataPagamento: string;
  observacao: string | null;
  createdAt: string;
}

export interface PonteEstadoItem {
  emendaId: string;
  codigoEmenda: string | null;
  ano: number;
  objeto: string | null;
  orgaoEstadual: string | null;
  dataObFederal: string | null;
  numeroOb: string | null;
  diasNoEstado: number | null;
  valorEntrouEstado: number;
  valorRepassado: number;
  saldoPendente: number;
  municipio: string | null;
  destinatario: string | null;
}

export interface PautaRow {
  emendaId: string;
  codigoEmenda: string | null;
  numeroOb: string | null;
  dataOb: string | null;
  destinatario: string | null;
  municipio: string | null;
  valorEntrou: number;
  saldoPendente: number;
  diasNoEstado: number | null;
}

export interface LoaCotaResumo {
  ano: number;
  teto: number;
  indicadoSaude: number;
  indicadoDemais: number;
  indicadoTotal: number;
  /** Mínimo constitucional ASPS: 50% do teto das emendas individuais. */
  minimoSaude: number;
  faltaSaudeParaMinimo: number;
  /** Teto restante para áreas não-saúde, já reservando o mínimo de saúde. */
  saldoLivreDemais: number;
  saldoTotal: number;
  percentualSaude: number;
  percentualDemais: number;
  percentualUtilizado: number;
  configurado: boolean;
}

export interface PlanilhaEmendaRow {
  ano: number;
  codigoEmenda?: string | null;
  numeroEmenda?: string | null;
  objeto: string;
  municipio?: string | null;
  entidadeNome?: string | null;
  entidadeCnpj?: string | null;
  setor?: string | null;
  modalidade?: string | null;
  autoriaVinculo?: string | null;
  rotaRecurso?: string | null;
  orgaoEstadual?: string | null;
  orgaoOrcamentario?: string | null;
  valorIndicado: number;
  valorEmpenhado?: number | null;
  valorPago?: number | null;
}

export interface EquilibrioMunicipio {
  ibge: string;
  nome: string;
  macroRegiao: string | null;
  populacao: number | null;
  votos2026: number;
  pctVotos2026: number | null;
  totalDestinado: number;
  totalPago: number;
  emendasCount: number;
  pedidosEmendaAbertos: number;
  /** R$ destinados por voto obtido em 2026 (null quando sem votos). */
  destinadoPorVoto: number | null;
}

export type SaudeSubclasse = 'custeio_mac' | 'custeio_pap' | 'equipamento' | 'obra';

export const SAUDE_SUBCLASSE_LABELS: Record<SaudeSubclasse, string> = {
  custeio_mac: 'Custeio MAC (média e alta complexidade)',
  custeio_pap: 'Custeio PAP (atenção primária)',
  equipamento: 'Equipamento / material permanente',
  obra: 'Obra (construção/reforma)',
};

export type TimelineMarcoTipo =
  | 'pedido_presencial'
  | 'indicacao_loa'
  | 'empenho'
  | 'ob_paga'
  | 'repasse_estadual'
  | 'entregue';

export type TimelineMarcoStatus = 'concluido' | 'pendente' | 'nao_aplica';

export interface TimelineMarco {
  marco: TimelineMarcoTipo;
  titulo: string;
  status: TimelineMarcoStatus;
  data: string | null;
  detalhe: string | null;
}

export interface ExtratoLinha {
  emendaId: string;
  codigoEmenda: string | null;
  ano: number;
  objeto: string | null;
  valorIndicado: number;
  valorPago: number;
  entregasConcluidas: number;
  entregas: string[];
}

export interface ExtratoInstitucional {
  tipo: 'municipio' | 'entidade';
  id: string;
  titulo: string;
  subtitulo: string | null;
  cnpj: string | null;
  municipio: string | null;
  geradoEm: string;
  totalIndicado: number;
  totalPago: number;
  totalEntregas: number;
  linhas: ExtratoLinha[];
}

export interface CobrancaRegularizacao {
  contatoNome: string | null;
  telefone: string | null;
  whatsappUrl: string | null;
  mensagem: string;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}
