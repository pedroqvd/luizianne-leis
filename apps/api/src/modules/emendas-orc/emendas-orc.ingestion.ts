import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  TransparenciaApiClient,
  TransparenciaEmenda,
  TransparenciaEmendaDocumento,
} from './transparencia-api.client';
import {
  classifyFavorecido,
  EmendaDocumentoUpsertItem,
  EmendaUpsertItem,
  EmendasOrcRepository,
} from './emendas-orc.repository';
import { CacheService } from '../../infra/cache/cache.service';
import {
  isLuiziannePix,
  mapFundoAFundoToEnrichment,
  mapPixToEnrichment,
  mapTedToEnrichment,
  TransferegovApiClient,
  TransferegovEnrichmentItem,
} from './transferegov-api.client';

export function parseBrNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const raw = String(v).trim();
  if (!raw) return null;
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const direct = parseFloat(raw);
    return Number.isFinite(direct) ? direct : null;
  }
  const str = raw.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(str);
  return Number.isFinite(n) ? n : null;
}

export function parsePtBrDate(raw?: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

export function parseLocalidadeGasto(
  localidadeRaw?: string | null,
  fallbackMunicipio?: string | null,
  fallbackUf?: string | null,
): {
  localidade_gasto: string | null;
  municipio: string | null;
  uf: string | null;
  esfera_destino_oficial: 'municipal' | 'estadual' | 'nacional' | 'exterior' | 'indefinido';
} {
  const loc = (localidadeRaw ?? fallbackMunicipio ?? '').trim() || null;
  if (!loc) {
    return {
      localidade_gasto: null,
      municipio: fallbackMunicipio?.trim() || null,
      uf: fallbackUf?.trim() || null,
      esfera_destino_oficial: 'indefinido',
    };
  }

  const cityUfMatch = loc.match(/^(.+?)\s*-\s*([A-Z]{2})$/i);
  if (cityUfMatch) {
    return {
      localidade_gasto: loc,
      municipio: cityUfMatch[1].trim(),
      uf: cityUfMatch[2].toUpperCase(),
      esfera_destino_oficial: 'municipal',
    };
  }

  const upper = loc
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

  if (upper.includes('(UF)') || upper === 'CEARA' || upper === 'ESTADO DO CEARA') {
    const isCe = upper.includes('CEARA') || upper.startsWith('CE ');
    return {
      localidade_gasto: loc,
      municipio: 'Estado do Ceará (Governo/Fundo Estadual)',
      uf: isCe ? 'CE' : fallbackUf?.trim() || null,
      esfera_destino_oficial: 'estadual',
    };
  }

  if (upper.includes('NACIONAL') || upper.includes('MULTIPLO')) {
    return {
      localidade_gasto: loc,
      municipio: loc,
      uf: fallbackUf?.trim() || null,
      esfera_destino_oficial: 'nacional',
    };
  }

  if (upper.includes('EXTERIOR')) {
    return {
      localidade_gasto: loc,
      municipio: loc,
      uf: null,
      esfera_destino_oficial: 'exterior',
    };
  }

  return {
    localidade_gasto: loc,
    municipio: fallbackMunicipio?.trim() || loc,
    uf: fallbackUf?.trim() || (upper.includes('CEARA') ? 'CE' : null),
    esfera_destino_oficial: 'indefinido',
  };
}

export function mapTransparenciaEmendaToRow(
  e: TransparenciaEmenda,
  fallbackYear: number,
): EmendaUpsertItem {
  const funcaoDesc = (e.funcao ?? e.descricaoFuncao ?? '').trim() || null;
  const subfuncaoDesc = (e.subfuncao ?? e.descricaoSubfuncao ?? '').trim() || null;
  const locParsed = parseLocalidadeGasto(
    e.localidadeDoGasto ?? e.localidadeGasto,
    e.nomeMunicipio,
    e.siglaUf,
  );

  const empenhado = parseBrNumber(e.valorEmpenhado) ?? 0;
  const dotacaoRaw = parseBrNumber(e.valorDotacaoAtualizada);
  const dotacao = dotacaoRaw && dotacaoRaw > 0 ? dotacaoRaw : empenhado;
  const liquidado = parseBrNumber(e.valorLiquidado) ?? 0;
  const pago = parseBrNumber(e.valorPago) ?? 0;
  const restoInscrito = parseBrNumber(e.valorRestoInscrito) ?? 0;
  const restoCancelado = parseBrNumber(e.valorRestoCancelado) ?? 0;
  const restoPago = parseBrNumber(e.valorRestoPago) ?? 0;
  const pagoTotal = Number((pago + restoPago).toFixed(2));

  const fallbackDesc = [funcaoDesc, subfuncaoDesc].filter(Boolean).join(' — ') || null;

  return {
    ano: e.ano ?? fallbackYear,
    codigo_emenda: e.codigoEmenda?.trim() || null,
    numero_emenda: (e.numeroEmenda ?? e.localizador)?.trim() || null,
    tipo_emenda: e.tipoEmenda?.trim() || null,
    nome_autor: e.nomeAutor?.trim() || null,
    codigo_autor: e.codigoAutor?.trim() || null,
    funcao: e.codigoFuncao?.trim() || null,
    descricao_funcao: funcaoDesc,
    subfuncao: e.codigoSubfuncao?.trim() || null,
    descricao_subfuncao: subfuncaoDesc,
    descricao: e.descricao?.trim() || e.descricaoProgramatica?.trim() || fallbackDesc,
    localidade_gasto: locParsed.localidade_gasto,
    esfera_destino_oficial: locParsed.esfera_destino_oficial,
    valor_dotacao: dotacao,
    valor_empenhado: empenhado,
    valor_liquidado: liquidado,
    valor_pago: pago,
    valor_resto_inscrito: restoInscrito,
    valor_resto_cancelado: restoCancelado,
    valor_resto_pago: restoPago,
    valor_pago_total: pagoTotal,
    orgao_orcamentario: (e.nomeOrgaoSuperior ?? e.nomeOrgao)?.trim() || null,
    municipio: locParsed.municipio,
    uf: locParsed.uf,
    payload: e,
  };
}

export function mapTransparenciaDocToRow(
  d: TransparenciaEmendaDocumento,
): EmendaDocumentoUpsertItem | null {
  const codigo = (d.codigoDocumento ?? d.codigoDocumentoResumido ?? String(d.id ?? '')).trim();
  if (!codigo) return null;

  const faseNorm = (d.fase ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const fase: EmendaDocumentoUpsertItem['fase'] = faseNorm.includes('pagamento')
    ? 'pagamento'
    : faseNorm.includes('liquidac')
      ? 'liquidacao'
      : faseNorm.includes('empenho')
        ? 'empenho'
        : 'outro';

  const nomeFav = d.nomeFavorecido?.trim() || null;
  const cnpjFav = d.codigoFavorecido?.trim().slice(0, 20) || null;

  return {
    codigo_documento: codigo,
    fase,
    especie_tipo: d.especieTipo?.trim() || null,
    data_documento: parsePtBrDate(d.data),
    valor: parseBrNumber(d.valor ?? d.valorDocumento),
    cnpj_favorecido: cnpjFav,
    nome_favorecido: nomeFav,
    tipo_favorecido: classifyFavorecido(nomeFav, cnpjFav),
    orgao_superior: (d.nomeOrgaoSuperior ?? d.orgaoSuperior)?.trim() || null,
    unidade_gestora: (d.nomeUnidadeGestora ?? d.ug)?.trim() || null,
    acao_orcamentaria: (d.nomeAcao ?? d.acao)?.trim() || null,
    observacao: d.observacao?.trim() || null,
    payload: d,
  };
}

@Injectable()
export class EmendasOrcIngestion {
  private readonly logger = new Logger(EmendasOrcIngestion.name);
  private running = false;

  constructor(
    private readonly client: TransparenciaApiClient,
    private readonly repo: EmendasOrcRepository,
    private readonly cache: CacheService,
    private readonly transferegov: TransferegovApiClient,
  ) {}

  @Cron(process.env.EMENDAS_ORC_CRON ?? '0 3 * * 5')
  async run() {
    if (this.running) {
      this.logger.warn('emendas ingestion already running, skipping');
      return;
    }
    this.running = true;
    try {
      if (this.client.available) {
        try {
          await this.ingest();
        } catch (err: any) {
          this.logger.error(`Portal da Transparência falhou: ${err?.message ?? err}`);
        }
      } else {
        this.logger.warn('TransparenciaApiClient não disponível — configure TRANSPARENCIA_API_KEY (Transferegov segue rodando)');
      }
      // Transferegov.br é público e gratuito (sem chave): roda SEMPRE, com ou sem TRANSPARENCIA_API_KEY.
      await this.syncTransferegov();
    } finally {
      this.running = false;
    }
  }

  /**
   * Enriquecimento via Transferegov.br (custo R$ 0, sem chave):
   *  - PIX: descobre planos de ação pelo nome da parlamentar (revalidado: só Luizianne)
   *  - TED / Fundo a Fundo: cruza pelos códigos de emenda já da Luizianne em emendas_orcamentarias
   */
  async syncTransferegov(): Promise<{ pix: number; ted: number; fundoAFundo: number; errors: number }> {
    const result = { pix: 0, ted: 0, fundoAFundo: 0, errors: 0 };
    if (!this.transferegov.available) {
      this.logger.warn('Transferegov desabilitado (TRANSFEREGOV_DISABLED=true)');
      return result;
    }
    this.logger.log('starting Transferegov.br enrichment (PIX / TED / Fundo a Fundo — origem: Luizianne Lins)');

    // 1) Emendas PIX (Transferências Especiais)
    const maxPix = Number(process.env.TRANSFEREGOV_MAX_PIX ?? 300);
    try {
      const planos = (await this.transferegov.listPixPlanosLuizianne()).filter(isLuiziannePix);
      const items: TransferegovEnrichmentItem[] = [];
      for (const plano of planos.slice(0, maxPix)) {
        try {
          const det = await this.transferegov.getPixDetalhes(plano.id_plano_acao);
          items.push(mapPixToEnrichment(plano, det));
        } catch (err: any) {
          result.errors++;
          this.logger.warn(`PIX ${plano.id_plano_acao}: detalhes indisponíveis (${err?.message}) — gravando só o plano`);
          items.push(mapPixToEnrichment(plano));
        }
      }
      const res = await this.repo.upsertTransferegov(items);
      result.pix = res.upserted;
      result.errors += res.errors;
    } catch (err: any) {
      result.errors++;
      this.logger.warn(`Transferegov PIX falhou: ${err?.message ?? err}`);
    }

    // 2) TED e Fundo a Fundo por código de emenda (já 100% Luizianne)
    const limit = Number(process.env.TRANSFEREGOV_MAX_EMENDAS ?? 80);
    let candidates: Array<{ id: number; codigo_emenda: string; ano: number }> = [];
    try {
      candidates = await this.repo.listCodigosForTransferegovSync(limit);
    } catch (err: any) {
      result.errors++;
      this.logger.warn(`Transferegov: falha ao listar emendas candidatas: ${err?.message ?? err}`);
    }
    for (const cand of candidates) {
      const codigo = cand.codigo_emenda.trim();
      try {
        const teds = await this.transferegov.listTedPorEmenda(codigo);
        const fafs = await this.transferegov.listFundoAFundoPorEmenda(codigo);
        const items = [
          ...teds.map((t) => mapTedToEnrichment(codigo, t)),
          ...fafs.map((f) => mapFundoAFundoToEnrichment(codigo, f)),
        ];
        if (items.length) {
          const res = await this.repo.upsertTransferegov(items);
          result.errors += res.errors;
        }
        result.ted += teds.length;
        result.fundoAFundo += fafs.length;
        await this.repo.markTransferegovSynced(cand.id);
      } catch (err: any) {
        result.errors++;
        this.logger.warn(`Transferegov TED/FAF ignorado para ${codigo}: ${err?.message ?? err}`);
      }
    }

    try {
      await this.cache.invalidate('emendas-orc:*');
    } catch {
      /* cache opcional */
    }
    this.logger.log(
      `Transferegov done: pix=${result.pix} ted=${result.ted} fundo_a_fundo=${result.fundoAFundo} errors=${result.errors}`,
    );
    return result;
  }

  async ingest(): Promise<{ upserted: number; docsEnriched: number }> {
    this.logger.log('starting emendas orçamentárias ingestion (origin: Luizianne Lins)');
    let upserted = 0;

    const currentYear = new Date().getFullYear();
    const startYear = Number(process.env.EMENDAS_ORC_START_YEAR ?? 2015);
    const years: number[] = [];
    for (let y = currentYear; y >= startYear; y--) years.push(y);

    for (const ano of years) {
      this.logger.log(`ingesting emendas ano=${ano}`);
      const buffer: EmendaUpsertItem[] = [];
      for await (const e of this.client.iterEmendasAno(ano)) {
        buffer.push(mapTransparenciaEmendaToRow(e, ano));

        if (buffer.length >= 80) {
          const batch = buffer.splice(0, buffer.length);
          const res = await this.repo.upsertBatch(batch);
          upserted += res.upserted;
        }
      }
      if (buffer.length > 0) {
        const res = await this.repo.upsertBatch(buffer);
        upserted += res.upserted;
      }
    }

    // Nível 2: enriquece documentos (NE/OB + CNPJ favorecido + ação/observação) respeitando rate-limit da CGU
    let docsEnriched = 0;
    const candidates = await this.repo.listCandidatesForDocumentSync(50);
    for (const cand of candidates) {
      try {
        const rawDocs = await this.client.listDocumentosEmenda(cand.codigo_emenda);
        const mapped = rawDocs
          .map((d) => mapTransparenciaDocToRow(d))
          .filter((x): x is EmendaDocumentoUpsertItem => Boolean(x));
        await this.repo.saveEmendaDocumentos(cand.id, cand.codigo_emenda, mapped);
        docsEnriched++;
        await new Promise((r) => setTimeout(r, 700));
      } catch (err: any) {
        this.logger.warn(`doc sync skipped for ${cand.codigo_emenda}: ${err.message}`);
      }
    }

    await this.cache.invalidate('emendas-orc:*');
    await this.cache.invalidate('v2.4:*');
    this.logger.log(`emendas ingestion done: ${upserted} upserted, ${docsEnriched} enriched with documents`);
    return { upserted, docsEnriched };
  }
}
