import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

/** Token opcional para sobrescrever as opções do client via DI (não provido por padrão). */
export const TRANSFEREGOV_CLIENT_OPTIONS = 'TRANSFEREGOV_CLIENT_OPTIONS';

/**
 * Cliente GRATUITO (sem chave) das APIs de dados abertos do Transferegov.br.
 * Base: https://api-publica.transferegov.gestao.gov.br/{modulo}/{recurso}
 *   - especiais     → Transferências Especiais (Emendas PIX)  [docs: /especiais/docs]
 *   - ted           → Termo de Execução Descentralizada       [docs: /ted/docs]
 *   - fundoafundo   → Transferências Fundo a Fundo            [docs: /fundoafundo/docs]
 * Paginação: ?pagina=N&tamanho_da_pagina=M (máx. 200). Resposta: { data: [...], total_pages, ... }.
 * Filtros: parâmetros de query com o nome da coluna (?id_plano_acao=123).
 * Os filtros de texto da API são aproximados, por isso SEMPRE revalidamos no cliente
 * (regra "100% origem na Luizianne").
 */

const ALLOWED_TRANSFEREGOV_DOMAINS = ['api-publica.transferegov.gestao.gov.br'];

export type TransferegovModulo = 'especiais' | 'ted' | 'fundoafundo';
export type TransferegovRow = Record<string, any>;
export type FetchLike = (url: string, init?: any) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<any>;
}>;

export interface TransferegovClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  retries?: number;
  pageSize?: number;
  maxPages?: number;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
}

/** Nomes de recursos configuráveis via env (caso o Transferegov renomeie endpoints). */
export const TRANSFEREGOV_RESOURCES = {
  pixPlanosAcao: process.env.TRANSFEREGOV_PIX_PLANOS ?? 'planos-acao-especiais',
  pixExecutores: process.env.TRANSFEREGOV_PIX_EXECUTORES ?? 'executores-especiais',
  pixMetas: process.env.TRANSFEREGOV_PIX_METAS ?? 'meta-especiais',
  pixRelatoriosGestao: process.env.TRANSFEREGOV_PIX_RELATORIOS ?? 'relatorios-gestao-novos-especiais',
  pixBeneficiarios: process.env.TRANSFEREGOV_PIX_BENEFICIARIOS ?? 'beneficiarios-especiais',
  tedEventos: process.env.TRANSFEREGOV_TED_EVENTOS ?? 'eventos',
  tedNotasCredito: process.env.TRANSFEREGOV_TED_NOTAS ?? 'notas-credito',
  tedPlanosAcao: process.env.TRANSFEREGOV_TED_PLANOS ?? 'planos-acao',
  tedTermos: process.env.TRANSFEREGOV_TED_TERMOS ?? 'termos-execucao',
  fafBeneficiarios: process.env.TRANSFEREGOV_FAF_BENEFICIARIOS ?? 'programas-beneficiarios',
  fafPlanosAcao: process.env.TRANSFEREGOV_FAF_PLANOS ?? 'planos-acao',
  fafRelatoriosGestao: process.env.TRANSFEREGOV_FAF_RELATORIOS ?? 'relatorios-gestao',
  fafRelatoriosAcoes: process.env.TRANSFEREGOV_FAF_RELATORIOS_ACOES ?? 'relatorios-gestao-acoes',
};

export class TransferegovHttpError extends Error {
  constructor(public readonly status: number, url: string) {
    super(`Transferegov HTTP ${status} em ${url}`);
  }
}

export function normalizeName(v: unknown): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Regra "100% origem na Luizianne": nome do parlamentar precisa conter LUIZIANNE. */
export function isLuiziannePix(row: TransferegovRow | null | undefined): boolean {
  if (!row) return false;
  return normalizeName(row.nome_parlamentar_emenda_plano_acao).includes('LUIZIANNE');
}

@Injectable()
export class TransferegovApiClient {
  private readonly logger = new Logger(TransferegovApiClient.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly pageSize: number;
  private readonly maxPages: number;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;

  /** Sem chave: sempre disponível (desligável com TRANSFEREGOV_DISABLED=true). */
  readonly available: boolean;

  // @Optional + token: no container do Nest nada é provido e `opts` chega undefined (usa o default);
  // nos testes passamos as opções via `new`. Sem isso o Nest tentava injetar `Object` e o boot quebrava.
  constructor(
    @Optional() @Inject(TRANSFEREGOV_CLIENT_OPTIONS) opts: TransferegovClientOptions = {},
  ) {
    opts = opts ?? {};
    this.baseUrl = (opts.baseUrl
      ?? process.env.TRANSFEREGOV_API_BASE_URL
      ?? 'https://api-publica.transferegov.gestao.gov.br').replace(/\/+$/, '');
    this.validateBaseUrl(this.baseUrl);
    this.timeoutMs = opts.timeoutMs ?? Number(process.env.TRANSFEREGOV_TIMEOUT_MS ?? 25_000);
    this.retries = opts.retries ?? 2;
    this.pageSize = Math.min(200, Math.max(1, opts.pageSize ?? 100));
    this.maxPages = opts.maxPages ?? 50;
    this.fetchImpl = opts.fetchImpl ?? ((url, init) => (globalThis as any).fetch(url, init));
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.available = process.env.TRANSFEREGOV_DISABLED !== 'true';
  }

  private validateBaseUrl(url: string) {
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      throw new Error(`TRANSFEREGOV_API_BASE_URL inválida: ${url}`);
    }
    if (!ALLOWED_TRANSFEREGOV_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      throw new Error(`Domínio não permitido para Transferegov: ${host}`);
    }
  }

  buildUrl(modulo: TransferegovModulo, recurso: string, params: Record<string, unknown> = {}): string {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue;
      qs.set(k, String(v));
    }
    const q = qs.toString();
    return `${this.baseUrl}/${modulo}/${recurso}${q ? `?${q}` : ''}`;
  }

  /** GET com timeout (AbortController) e retry leve (429/5xx/erro de rede). */
  async getPage(
    modulo: TransferegovModulo,
    recurso: string,
    params: Record<string, unknown> = {},
  ): Promise<{ data: TransferegovRow[]; totalPages: number | null }> {
    const url = this.buildUrl(modulo, recurso, params);
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(url, {
          headers: { Accept: 'application/json', 'User-Agent': 'luizianne-monitor/1.0' },
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const err = new TransferegovHttpError(res.status, url);
          if (res.status === 429 || res.status >= 500) throw err;
          if (res.status === 404) return { data: [], totalPages: 0 };
          lastErr = err;
          break; // 4xx não-retriável
        }
        const body = await res.json();
        return parseTransferegovBody(body);
      } catch (err) {
        lastErr = err;
        if (attempt < this.retries) await this.sleep(500 * 2 ** attempt);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  /** Itera todas as páginas (pagina/tamanho_da_pagina) até esgotar ou maxPages. */
  async listAll(
    modulo: TransferegovModulo,
    recurso: string,
    params: Record<string, unknown> = {},
    maxPages = this.maxPages,
  ): Promise<TransferegovRow[]> {
    const out: TransferegovRow[] = [];
    for (let pagina = 1; pagina <= maxPages; pagina++) {
      const { data, totalPages } = await this.getPage(modulo, recurso, {
        ...params,
        pagina,
        tamanho_da_pagina: this.pageSize,
      });
      out.push(...data);
      if (data.length < this.pageSize) break;
      if (totalPages !== null && pagina >= totalPages) break;
    }
    return out;
  }

  // ── Emendas PIX (Transferências Especiais) ───────────────────────────────
  async listPixPlanosLuizianne(): Promise<TransferegovRow[]> {
    const nome = process.env.TRANSFEREGOV_PARLAMENTAR_NOME ?? 'Luizianne Lins';
    const rows = await this.listAll('especiais', TRANSFEREGOV_RESOURCES.pixPlanosAcao, {
      nome_parlamentar_emenda_plano_acao: nome,
    });
    return rows.filter(isLuiziannePix);
  }

  async getPixDetalhes(idPlanoAcao: number | string): Promise<PixDetalhes> {
    const executores = await this.listAll('especiais', TRANSFEREGOV_RESOURCES.pixExecutores,
      { id_plano_acao: idPlanoAcao }, 3);
    const metas: TransferegovRow[] = [];
    for (const ex of executores.slice(0, 5)) {
      if (ex.id_executor == null) continue;
      metas.push(...await this.listAll('especiais', TRANSFEREGOV_RESOURCES.pixMetas,
        { id_executor: ex.id_executor }, 2));
    }
    const relatorios = await this.listAll('especiais', TRANSFEREGOV_RESOURCES.pixRelatoriosGestao,
      { id_plano_acao: idPlanoAcao }, 2);
    return { executores, metas, relatorios };
  }

  // ── TED: emenda → eventos da nota de crédito → plano de ação ────────────
  async listTedPorEmenda(codigoEmenda: string): Promise<TedDetalhes[]> {
    const eventos = (await this.listAll('ted', TRANSFEREGOV_RESOURCES.tedEventos,
      { ptres_codigo_autor_emenda: codigoEmenda }, 5))
      .filter((e) => String(e.ptres_codigo_autor_emenda ?? '').trim() === codigoEmenda);
    const notaIds = [...new Set(eventos.map((e) => e.id_nota).filter((x) => x != null))];
    const planoIds = new Set<string>();
    for (const idNota of notaIds.slice(0, 20)) {
      const notas = await this.listAll('ted', TRANSFEREGOV_RESOURCES.tedNotasCredito, { id_nota: idNota }, 1);
      for (const n of notas) {
        if (String(n.id_nota) === String(idNota) && n.id_plano_acao != null) planoIds.add(String(n.id_plano_acao));
      }
    }
    const out: TedDetalhes[] = [];
    for (const idPlano of planoIds) {
      const planos = await this.listAll('ted', TRANSFEREGOV_RESOURCES.tedPlanosAcao, { id_plano_acao: idPlano }, 1);
      const plano = planos.find((p) => String(p.id_plano_acao) === idPlano);
      if (!plano) continue;
      const termos = await this.listAll('ted', TRANSFEREGOV_RESOURCES.tedTermos, { id_plano_acao: idPlano }, 1);
      const valorEmenda = eventos.reduce((s, e) => s + (Number(e.vl_evento) || 0), 0);
      out.push({ plano, termos, valorEmenda });
    }
    return out;
  }

  // ── Fundo a Fundo: beneficiário com nº da emenda → plano de ação ─────────
  async listFundoAFundoPorEmenda(codigoEmenda: string): Promise<FafDetalhes[]> {
    const benefs = (await this.listAll('fundoafundo', TRANSFEREGOV_RESOURCES.fafBeneficiarios,
      { numero_emenda_beneficiario_programa: codigoEmenda }, 3))
      .filter((b) => String(b.numero_emenda_beneficiario_programa ?? '').trim() === codigoEmenda);
    const out: FafDetalhes[] = [];
    for (const b of benefs.slice(0, 20)) {
      const planos = (await this.listAll('fundoafundo', TRANSFEREGOV_RESOURCES.fafPlanosAcao, {
        id_programa: b.id_programa,
        cnpj_ente_recebedor_plano_acao: b.cnpj_beneficiario_programa,
      }, 2)).filter((p) =>
        String(p.id_programa) === String(b.id_programa)
        && onlyDigits(p.cnpj_ente_recebedor_plano_acao) === onlyDigits(b.cnpj_beneficiario_programa));
      for (const plano of planos.slice(0, 5)) {
        const relatorios = await this.listAll('fundoafundo', TRANSFEREGOV_RESOURCES.fafRelatoriosGestao,
          { id_plano_acao: plano.id_plano_acao }, 2);
        const ultimo = latestBy(relatorios, 'data_relatorio_gestao');
        const acoes = ultimo?.id_relatorio_gestao != null
          ? await this.listAll('fundoafundo', TRANSFEREGOV_RESOURCES.fafRelatoriosAcoes,
            { id_relatorio_gestao: ultimo.id_relatorio_gestao }, 2)
          : [];
        out.push({ beneficiario: b, plano, relatorios, acoesRelatorio: acoes });
      }
    }
    return out;
  }
}

export interface PixDetalhes {
  executores: TransferegovRow[];
  metas: TransferegovRow[];
  relatorios: TransferegovRow[];
}
export interface TedDetalhes {
  plano: TransferegovRow;
  termos: TransferegovRow[];
  valorEmenda: number;
}
export interface FafDetalhes {
  beneficiario: TransferegovRow;
  plano: TransferegovRow;
  relatorios: TransferegovRow[];
  acoesRelatorio: TransferegovRow[];
}

export function parseTransferegovBody(body: any): { data: TransferegovRow[]; totalPages: number | null } {
  if (Array.isArray(body)) return { data: body, totalPages: null };
  const data = Array.isArray(body?.data) ? body.data : [];
  const tp = Number(body?.total_pages);
  return { data, totalPages: Number.isFinite(tp) ? tp : null };
}

function onlyDigits(v: unknown): string {
  return String(v ?? '').replace(/\D/g, '');
}

export function latestBy(rows: TransferegovRow[], field: string): TransferegovRow | null {
  if (!rows.length) return null;
  return [...rows].sort((a, b) => String(b[field] ?? '').localeCompare(String(a[field] ?? '')))[0];
}

// ── Mapeamento para a tabela emenda_transferegov ──────────────────────────

export interface TransferegovEnrichmentItem {
  codigo_emenda: string | null;
  modalidade: 'pix' | 'ted' | 'fundo_a_fundo';
  id_origem: string;
  numero_instrumento: string | null;
  ano: number | null;
  nome_parlamentar: string | null;
  situacao: string | null;
  objeto: string | null;
  titulo_projeto: string | null;
  meta_fisica: string | null;
  beneficiario_nome: string | null;
  beneficiario_cnpj: string | null;
  unidade_executora: string | null;
  unidade_executora_sigla: string | null;
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  situacao_conta: string | null;
  situacao_relatorio_gestao: string | null;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
  valor_total: number | null;
  valor_contrapartida: number | null;
  percentual_execucao_fisica: number | null;
  raw: Record<string, unknown>;
}

function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
}
function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function isoDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
function joinDv(n: unknown, dv: unknown): string | null {
  const a = str(n);
  if (!a) return null;
  const d = str(dv);
  return d ? `${a}-${d}` : a;
}

export function mapPixToEnrichment(
  plano: TransferegovRow,
  det: PixDetalhes = { executores: [], metas: [], relatorios: [] },
): TransferegovEnrichmentItem {
  const exec = det.executores[0] ?? {};
  const metaFisica = det.metas
    .map((m) => {
      const nome = str(m.nome_meta) ?? str(m.desc_meta);
      if (!nome) return null;
      const qt = num(m.qt_unidade_meta);
      const un = str(m.un_medida_meta);
      return qt !== null ? `${nome} (${qt}${un ? ` ${un}` : ''})` : nome;
    })
    .filter(Boolean)
    .join('; ') || null;
  const rel = latestBy(det.relatorios, 'data_relatorio_gestao_novo');
  const custeio = num(plano.valor_custeio_plano_acao) ?? 0;
  const invest = num(plano.valor_investimento_plano_acao) ?? 0;
  const codigo = str(plano.numero_emenda_parlamentar_plano_acao);

  return {
    codigo_emenda: codigo,
    modalidade: 'pix',
    id_origem: String(plano.id_plano_acao),
    numero_instrumento: str(plano.codigo_plano_acao),
    ano: num(plano.ano_emenda_parlamentar_plano_acao) ?? num(plano.ano_plano_acao),
    nome_parlamentar: str(plano.nome_parlamentar_emenda_plano_acao),
    situacao: str(plano.situacao_plano_acao),
    objeto: str(plano.nome_objeto) ?? str(exec.objeto_executor) ?? str(plano.detalhamento_objeto),
    titulo_projeto: null,
    meta_fisica: metaFisica,
    beneficiario_nome: str(exec.nome_executor),
    beneficiario_cnpj: str(exec.cnpj_executor)?.slice(0, 20) ?? null,
    unidade_executora: str(exec.nome_executor),
    unidade_executora_sigla: null,
    banco: str(plano.nome_banco_plano_acao) ?? str(exec.nome_banco_executor),
    agencia: joinDv(plano.numero_agencia_plano_acao, plano.dv_agencia_plano_acao)
      ?? joinDv(exec.numero_agencia_executor, exec.numero_dv_agencia_executor),
    conta: joinDv(plano.numero_conta_plano_acao, plano.dv_conta_plano_acao)
      ?? joinDv(exec.numero_conta_executor, exec.numero_dv_conta_executor),
    situacao_conta: str(plano.descricao_situacao_dado_bancario_plano_acao),
    situacao_relatorio_gestao: rel ? str(rel.situacao_relatorio_gestao_novo) : null,
    vigencia_inicio: null,
    vigencia_fim: null,
    valor_total: custeio + invest > 0 ? Number((custeio + invest).toFixed(2)) : null,
    valor_contrapartida: null,
    percentual_execucao_fisica: null,
    raw: { plano, executores: det.executores, metas: det.metas, relatorios: det.relatorios },
  };
}

export function mapTedToEnrichment(codigoEmenda: string, det: TedDetalhes): TransferegovEnrichmentItem {
  const p = det.plano;
  const termo = latestBy(det.termos, 'dt_assinatura_termo');
  const sigla = str(p.sigla_unidade_descentralizada) ?? str(p.sigla_unidade_responsavel_execucao);
  return {
    codigo_emenda: codigoEmenda,
    modalidade: 'ted',
    id_origem: String(p.id_plano_acao),
    numero_instrumento: str(p.codigo_plano_acao)
      ?? (p.sq_instrumento != null ? `${p.sq_instrumento}/${p.aa_instrumento ?? ''}` : null),
    ano: num(p.aa_plano_acao),
    nome_parlamentar: null,
    situacao: str(termo?.tx_situacao_termo) ?? str(p.tx_situacao_plano_acao),
    objeto: str(p.tx_objeto_plano_acao),
    titulo_projeto: str(p.tx_objeto_plano_acao)?.slice(0, 300) ?? null,
    meta_fisica: null,
    beneficiario_nome: str(p.unidade_descentralizada),
    beneficiario_cnpj: null,
    unidade_executora: str(p.unidade_descentralizada) ?? str(p.unidade_responsavel_execucao),
    unidade_executora_sigla: sigla,
    banco: null,
    agencia: null,
    conta: null,
    situacao_conta: null,
    situacao_relatorio_gestao: null,
    vigencia_inicio: isoDate(p.dt_inicio_vigencia),
    vigencia_fim: isoDate(p.dt_fim_vigencia),
    valor_total: num(p.vl_total_plano_acao) ?? (det.valorEmenda > 0 ? Number(det.valorEmenda.toFixed(2)) : null),
    valor_contrapartida: null,
    percentual_execucao_fisica: null,
    raw: { plano: p, termos: det.termos, valor_emenda_eventos: det.valorEmenda },
  };
}

export function mapFundoAFundoToEnrichment(codigoEmenda: string, det: FafDetalhes): TransferegovEnrichmentItem {
  const p = det.plano;
  const rel = latestBy(det.relatorios, 'data_relatorio_gestao');
  const percs = det.acoesRelatorio
    .map((a) => num(a.percentual_execucao_fisica_acao_relatorio_gestao_acao))
    .filter((x): x is number => x !== null);
  const perc = percs.length ? Number((percs.reduce((s, x) => s + x, 0) / percs.length).toFixed(2)) : null;
  const contrapartida = num(rel?.contrapartida_relatorio_gestao) ?? num(p.valor_recursos_proprios_plano_acao);
  return {
    codigo_emenda: codigoEmenda,
    modalidade: 'fundo_a_fundo',
    id_origem: String(p.id_plano_acao),
    numero_instrumento: str(p.codigo_plano_acao),
    ano: null,
    nome_parlamentar: str(det.beneficiario.nome_parlamentar_beneficiario_programa),
    situacao: str(p.situacao_plano_acao),
    objeto: str(p.objetivos_plano_acao) ?? str(p.diagnostico_plano_acao),
    titulo_projeto: null,
    meta_fisica: null,
    beneficiario_nome: str(p.nome_ente_recebedor_plano_acao) ?? str(det.beneficiario.nome_beneficiario_programa),
    beneficiario_cnpj: str(p.cnpj_ente_recebedor_plano_acao)?.slice(0, 20) ?? null,
    unidade_executora: str(p.nome_fundo_vinculado_plano_acao) ?? str(p.nome_ente_recebedor_plano_acao),
    unidade_executora_sigla: null,
    banco: null,
    agencia: null,
    conta: null,
    situacao_conta: null,
    situacao_relatorio_gestao: rel ? str(rel.situacao_relatorio_gestao) : null,
    vigencia_inicio: isoDate(p.data_inicio_vigencia_plano_acao),
    vigencia_fim: isoDate(p.data_fim_vigencia_plano_acao),
    valor_total: num(p.valor_total_plano_acao) ?? num(det.beneficiario.valor_beneficiario_programa),
    valor_contrapartida: contrapartida,
    percentual_execucao_fisica: perc,
    raw: { beneficiario: det.beneficiario, plano: p, relatorios: det.relatorios, acoes: det.acoesRelatorio },
  };
}
