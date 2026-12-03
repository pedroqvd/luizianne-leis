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
  ) {}

  @Cron(process.env.EMENDAS_ORC_CRON ?? '0 3 * * 5')
  async run() {
    if (!this.client.available) {
      this.logger.warn('TransparenciaApiClient não disponível — configure TRANSPARENCIA_API_KEY');
      return;
    }
    if (this.running) {
      this.logger.warn('emendas ingestion already running, skipping');
      return;
    }
    this.running = true;
    try {
      await this.ingest();
    } finally {
      this.running = false;
    }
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
