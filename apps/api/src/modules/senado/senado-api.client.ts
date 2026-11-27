import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from 'axios';

const ALLOWED_SENADO_DOMAINS = ['legis.senado.leg.br'];

export interface SenadoResolvedParlamentar {
  codigoParlamentar: number | null;
  nome: string;
  partido: string;
  uf: string;
  urlFoto?: string;
  status: 'active' | 'awaiting_posse_2027';
  source: 'env' | 'api_lookup' | 'transition';
}

export interface SenadoProcessoItem {
  id: number;
  codigoMateria?: number;
  identificacao?: string;
  casaIdentificadora?: string;
  enteIdentificador?: string;
  tipoConteudo?: string;
  ementa?: string;
  autoria?: string;
  tramitando?: string | boolean;
  situacaoAtual?: string;
  dataApresentacao?: string;
  dataSituacaoAtual?: string;
  dataDeliberacao?: string;
  siglaTipoDeliberacao?: string;
  urlDocumento?: string;
}

export interface SenadoRelatoriaItem {
  id: number;
  idProcesso?: number;
  codigoMateria?: number;
  identificacaoProcesso?: string;
  ementaProcesso?: string;
  autoriaProcesso?: string;
  siglaColegiado?: string;
  nomeColegiado?: string;
  descricaoTipoRelator?: string;
  tramitando?: string | boolean;
  dataApresentacaoProcesso?: string;
  dataDesignacao?: string;
  dataDestituicao?: string | null;
}

export interface SenadoVotacaoVote {
  codigoParlamentar?: number;
  nomeParlamentar?: string;
  siglaPartidoParlamentar?: string;
  siglaUFParlamentar?: string;
  siglaVotoParlamentar?: string;
  descricaoVotoParlamentar?: string | null;
}

export interface SenadoVotacaoItem {
  codigoSessaoVotacao: number;
  codigoSessao?: number;
  codigoMateria?: number;
  idProcesso?: number;
  identificacao?: string;
  sigla?: string;
  numero?: string | number;
  ano?: number;
  dataSessao?: string;
  descricaoVotacao?: string;
  ementa?: string;
  resultadoVotacao?: string;
  totalVotosSim?: number;
  totalVotosNao?: number;
  totalVotosAbstencao?: number;
  votos?: SenadoVotacaoVote[];
}

export interface SenadoPronunciamentoItem {
  CodigoPronunciamento: string | number;
  DataPronunciamento: string;
  SiglaCasaPronunciamento?: string;
  SiglaPartidoParlamentarNaData?: string;
  UfParlamentarNaData?: string;
  TextoResumo?: string;
  Indexacao?: string;
  UrlTexto?: string;
  UrlTextoBinario?: string;
  TipoUsoPalavra?: {
    Codigo?: string;
    Sigla?: string;
    Descricao?: string;
  };
  Publicacoes?: any;
}

export interface SenadoComissaoItem {
  IdentificacaoComissao?: {
    CodigoComissao?: string | number;
    SiglaComissao?: string;
    NomeComissao?: string;
    SiglaCasaComissao?: string;
  };
  DescricaoParticipacao?: string;
  DataInicio?: string;
  DataFim?: string;
}

function normalizeSearchName(val?: string | null): string {
  return (val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function ensureArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

/**
 * Cliente HTTP tipado para a API Dados Abertos do Senado Federal.
 * Docs: https://legis.senado.leg.br/dadosabertos/api-docs/swagger-ui/index.html
 *
 * Utiliza exclusivamente os endpoints ativos (não-depreciados):
 * - /senador/lista/atual e /senador/lista/legislatura/{leg}
 * - /processo?codigoParlamentarAutor={codigo}
 * - /processo/relatoria?codigoParlamentar={codigo}
 * - /votacao?codigoParlamentar={codigo}&dataInicio=...&dataFim=...
 * - /senador/{codigo}/discursos
 * - /senador/{codigo}/comissoes
 */
@Injectable()
export class SenadoApiClient {
  private readonly logger = new Logger(SenadoApiClient.name);
  private readonly http: AxiosInstance;
  private readonly minDelay = Number(process.env.SENADO_API_MIN_DELAY_MS ?? 200);
  private lastRequestAt = 0;
  private cachedParlamentar: { value: SenadoResolvedParlamentar; expiresAt: number } | null = null;

  constructor() {
    const baseURL = (
      process.env.SENADO_API_BASE_URL ?? 'https://legis.senado.leg.br/dadosabertos'
    ).replace(/\/+$/, '');

    this.validateBaseUrl(baseURL);

    this.http = axios.create({
      baseURL,
      timeout: 30_000,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'luizianne-leis/2.0 (+https://github.com/pedroqvd/luizianne-leis)',
      },
    });

    this.installRetryInterceptor();
    this.installRateLimitInterceptor();
  }

  private validateBaseUrl(url: string) {
    try {
      const parsed = new URL(url);
      const allowed = ALLOWED_SENADO_DOMAINS.some(
        (d) => parsed.hostname === d || parsed.hostname.endsWith(`.${d}`),
      );
      if (!allowed) {
        throw new Error(
          `SENADO_API_BASE_URL domain "${parsed.hostname}" is not in the allowed list: ${ALLOWED_SENADO_DOMAINS.join(', ')}`,
        );
      }
    } catch (e: any) {
      if (e.message?.includes('not in the allowed list')) throw e;
      throw new Error(`Invalid SENADO_API_BASE_URL: ${url}`);
    }
  }

  private installRetryInterceptor() {
    this.http.interceptors.response.use(
      (r) => r,
      async (err: AxiosError) => {
        const cfg = err.config as AxiosRequestConfig & { _retryCount?: number };
        if (!cfg) return Promise.reject(err);

        const status = err.response?.status ?? 0;
        const retriable =
          status === 429 ||
          (status >= 500 && status < 600) ||
          err.code === 'ECONNABORTED' ||
          err.code === 'ETIMEDOUT' ||
          err.code === 'ECONNRESET';

        cfg._retryCount = cfg._retryCount ?? 0;
        if (!retriable || cfg._retryCount >= 3) return Promise.reject(err);

        cfg._retryCount += 1;
        const delay = 600 * 2 ** cfg._retryCount;
        this.logger.debug(
          `Senado retry ${cfg._retryCount}/3 in ${delay}ms — ${cfg.url} (status=${status})`,
        );
        await new Promise((r) => setTimeout(r, delay));
        return this.http.request(cfg);
      },
    );
  }

  private installRateLimitInterceptor() {
    this.http.interceptors.request.use(async (config) => {
      const now = Date.now();
      const elapsed = now - this.lastRequestAt;
      if (elapsed < this.minDelay) {
        await new Promise((r) => setTimeout(r, this.minDelay - elapsed));
      }
      this.lastRequestAt = Date.now();
      return config;
    });
  }

  async resolveSenadora(): Promise<SenadoResolvedParlamentar> {
    const explicitCode = Number(process.env.SENADO_PARLAMENTAR_CODIGO ?? '');
    const targetName = (process.env.SENADO_PARLAMENTAR_NOME ?? 'Luizianne Lins').trim();

    if (Number.isInteger(explicitCode) && explicitCode > 0) {
      return {
        codigoParlamentar: explicitCode,
        nome: targetName,
        partido: 'REDE',
        uf: 'CE',
        urlFoto: `https://www.senado.leg.br/senadores/img/fotos-oficiais/senador${explicitCode}.jpg`,
        status: 'active',
        source: 'env',
      };
    }

    if (this.cachedParlamentar && this.cachedParlamentar.expiresAt > Date.now()) {
      return this.cachedParlamentar.value;
    }

    const needle = normalizeSearchName(targetName);
    const candidateEndpoints = ['/senador/lista/atual', '/senador/lista/legislatura/58', '/senador/lista/legislatura/57'];

    for (const ep of candidateEndpoints) {
      try {
        const { data } = await this.http.get(ep);
        const root =
          data?.ListaParlamentarEmExercicio ??
          data?.ListaParlamentarLegislatura;
        const list = ensureArray<any>(root?.Parlamentares?.Parlamentar);
        const found = list.find((p) => {
          const id = p?.IdentificacaoParlamentar ?? p;
          const n1 = normalizeSearchName(id?.NomeParlamentar);
          const n2 = normalizeSearchName(id?.NomeCompletoParlamentar);
          return (n1 && n1.includes(needle)) || (n2 && n2.includes(needle)) || (n1 && needle.includes(n1));
        });

        if (found) {
          const id = found.IdentificacaoParlamentar ?? found;
          const code = Number(id.CodigoParlamentar);
          if (Number.isInteger(code) && code > 0) {
            const resolved: SenadoResolvedParlamentar = {
              codigoParlamentar: code,
              nome: id.NomeParlamentar ?? targetName,
              partido: id.SiglaPartidoParlamentar ?? 'REDE',
              uf: id.UfParlamentar ?? 'CE',
              urlFoto:
                typeof id.UrlFotoParlamentar === 'string'
                  ? id.UrlFotoParlamentar.replace(/^http:\/\//i, 'https://')
                  : undefined,
              status: 'active',
              source: 'api_lookup',
            };
            this.cachedParlamentar = { value: resolved, expiresAt: Date.now() + 30 * 60_000 };
            return resolved;
          }
        }
      } catch {
        // Continua tentativa nos demais endpoints
      }
    }

    const transition: SenadoResolvedParlamentar = {
      codigoParlamentar: null,
      nome: targetName,
      partido: 'REDE',
      uf: 'CE',
      status: 'awaiting_posse_2027',
      source: 'transition',
    };
    this.cachedParlamentar = { value: transition, expiresAt: Date.now() + 15 * 60_000 };
    return transition;
  }

  async listAuthoredProcessos(codigoParlamentar: number): Promise<SenadoProcessoItem[]> {
    const { data } = await this.http.get<SenadoProcessoItem[]>('/processo', {
      params: { codigoParlamentarAutor: codigoParlamentar },
    });
    return Array.isArray(data) ? data : [];
  }

  async listRelatorias(codigoParlamentar: number): Promise<SenadoRelatoriaItem[]> {
    const { data } = await this.http.get<SenadoRelatoriaItem[]>('/processo/relatoria', {
      params: { codigoParlamentar },
    });
    return Array.isArray(data) ? data : [];
  }

  async listVotacoes(
    codigoParlamentar: number,
    dataInicio = '2027-02-01',
    dataFim?: string,
  ): Promise<SenadoVotacaoItem[]> {
    const end = new Date(dataFim ?? new Date().toISOString().slice(0, 10));
    const start = new Date(dataInicio);
    if (Number.isNaN(start.getTime()) || start > end) return [];

    const all: SenadoVotacaoItem[] = [];
    let cursor = new Date(start);
    const WINDOW_DAYS = 85;

    while (cursor <= end) {
      const winEnd = new Date(cursor.getTime() + WINDOW_DAYS * 86_400_000);
      const effectiveEnd = winEnd > end ? end : winEnd;
      const fromIso = cursor.toISOString().slice(0, 10);
      const toIso = effectiveEnd.toISOString().slice(0, 10);

      try {
        const { data } = await this.http.get<SenadoVotacaoItem[]>('/votacao', {
          params: {
            codigoParlamentar,
            dataInicio: fromIso,
            dataFim: toIso,
          },
        });
        if (Array.isArray(data)) {
          all.push(...data);
        }
      } catch (e: any) {
        this.logger.warn(`Senado /votacao window ${fromIso}..${toIso} failed: ${e.message}`);
      }

      cursor = new Date(effectiveEnd.getTime() + 86_400_000);
    }

    return all;
  }

  async listPronunciamentos(
    codigoParlamentar: number,
    dataInicio = '2027-02-01',
    dataFim?: string,
  ): Promise<SenadoPronunciamentoItem[]> {
    const fromCompact = dataInicio.replace(/-/g, '');
    const toCompact = (dataFim ?? new Date().toISOString().slice(0, 10)).replace(/-/g, '');
    const { data } = await this.http.get(`/senador/${codigoParlamentar}/discursos`, {
      params: { dataInicio: fromCompact, dataFim: toCompact },
    });
    const raw =
      data?.DiscursosParlamentar?.Parlamentar?.Pronunciamentos?.Pronunciamento;
    return ensureArray<SenadoPronunciamentoItem>(raw);
  }

  async listComissoes(codigoParlamentar: number): Promise<SenadoComissaoItem[]> {
    const { data } = await this.http.get(`/senador/${codigoParlamentar}/comissoes`);
    const raw =
      data?.MembroComissaoParlamentar?.Parlamentar?.MembroComissoes?.Comissao;
    return ensureArray<SenadoComissaoItem>(raw);
  }
}

export function parseSenadoIdentificacao(ident?: string | null): {
  sigla: string;
  numero: string | null;
  ano: number | null;
} {
  const raw = (ident ?? '').trim();
  const m = raw.match(/^([A-ZÇÃÕ]+)\s+(\d+)(?:\/(\d{4}))?/i);
  if (!m) {
    return { sigla: raw.split(/\s+/)[0]?.toUpperCase() || 'MAT', numero: null, ano: null };
  }
  return {
    sigla: m[1].toUpperCase(),
    numero: m[2] ?? null,
    ano: m[3] ? Number(m[3]) : null,
  };
}
