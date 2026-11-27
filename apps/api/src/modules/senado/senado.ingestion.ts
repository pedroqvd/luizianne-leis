import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SenadoApiClient, parseSenadoIdentificacao } from './senado-api.client';
import { SenadoRepository, SenadoMateriaUpsert } from './senado.repository';
import { CacheService } from '../../infra/cache/cache.service';

@Injectable()
export class SenadoIngestion {
  private readonly logger = new Logger(SenadoIngestion.name);
  private running = false;

  constructor(
    private readonly client: SenadoApiClient,
    private readonly repo: SenadoRepository,
    private readonly cache: CacheService,
  ) {}

  @Cron(process.env.SENADO_CRON ?? '15 */6 * * *')
  async scheduledSync() {
    if (process.env.NODE_ENV === 'test') return;
    return this.syncAll();
  }

  async syncAll() {
    if (this.running) {
      return { ok: true, skipped: true, reason: 'already_running' };
    }
    this.running = true;

    try {
      const senadora = await this.client.resolveSenadora();
      if (!senadora.codigoParlamentar) {
        this.logger.log(
          `Senado sync: ${senadora.nome} ainda em transição (${senadora.status}) — aguardando código parlamentar ativo no Senado.`,
        );
        return {
          ok: true,
          status: senadora.status,
          codigoParlamentar: null,
          materias: 0,
          relatorias: 0,
          votacoes: 0,
          pronunciamentos: 0,
          comissoes: 0,
        };
      }

      const code = senadora.codigoParlamentar;
      const startDate = process.env.SENADO_START_DATE ?? '2027-02-01';

      const [authored, relatorias, votacoes, discursos, comissoes] = await Promise.all([
        this.client.listAuthoredProcessos(code).catch((e) => {
          this.logger.warn(`Senado authored processos failed: ${e.message}`);
          return [];
        }),
        this.client.listRelatorias(code).catch((e) => {
          this.logger.warn(`Senado relatorias failed: ${e.message}`);
          return [];
        }),
        this.client.listVotacoes(code, startDate).catch((e) => {
          this.logger.warn(`Senado votacoes failed: ${e.message}`);
          return [];
        }),
        this.client.listPronunciamentos(code, startDate).catch((e) => {
          this.logger.warn(`Senado pronunciamentos failed: ${e.message}`);
          return [];
        }),
        this.client.listComissoes(code).catch((e) => {
          this.logger.warn(`Senado comissoes failed: ${e.message}`);
          return [];
        }),
      ]);

      const materiaItems: SenadoMateriaUpsert[] = [];

      for (const p of authored) {
        const codigoMateria = Number(p.codigoMateria ?? p.id);
        if (!codigoMateria) continue;
        const parsed = parseSenadoIdentificacao(p.identificacao);
        materiaItems.push({
          codigo_materia: codigoMateria,
          id_processo: p.id ?? null,
          sigla: parsed.sigla,
          numero: parsed.numero,
          ano: parsed.ano,
          identificacao: p.identificacao ?? `${parsed.sigla} ${codigoMateria}`,
          ementa: p.ementa ?? null,
          autoria: p.autoria ?? senadora.nome,
          papel: 'autoria',
          colegiado_sigla: p.enteIdentificador ?? null,
          situacao_atual: p.situacaoAtual ?? p.siglaTipoDeliberacao ?? null,
          tramitando: p.tramitando === true || String(p.tramitando).toLowerCase() === 'sim',
          data_apresentacao: p.dataApresentacao ?? null,
          data_ultima_atualizacao: p.dataSituacaoAtual ?? p.dataDeliberacao ?? null,
          url_documento:
            p.urlDocumento ??
            `https://www25.senado.leg.br/web/atividade/materias/-/materia/${codigoMateria}`,
          payload: p,
        });
      }

      for (const r of relatorias) {
        const codigoMateria = Number(r.codigoMateria ?? r.idProcesso ?? r.id);
        if (!codigoMateria) continue;
        const parsed = parseSenadoIdentificacao(r.identificacaoProcesso);
        materiaItems.push({
          codigo_materia: codigoMateria,
          id_processo: r.idProcesso ?? null,
          sigla: parsed.sigla,
          numero: parsed.numero,
          ano: parsed.ano,
          identificacao: r.identificacaoProcesso ?? `${parsed.sigla} ${codigoMateria}`,
          ementa: r.ementaProcesso ?? null,
          autoria: r.autoriaProcesso ?? null,
          papel: 'relatoria',
          colegiado_sigla: r.siglaColegiado ?? null,
          colegiado_nome: r.nomeColegiado ?? null,
          situacao_atual: r.descricaoTipoRelator ?? 'Relatoria',
          tramitando: r.tramitando === true || String(r.tramitando).toLowerCase() === 'sim',
          data_apresentacao: r.dataApresentacaoProcesso ?? null,
          data_ultima_atualizacao: r.dataDesignacao ?? null,
          url_documento: `https://www25.senado.leg.br/web/atividade/materias/-/materia/${codigoMateria}`,
          payload: r,
        });
      }

      const materiasUpserted = await this.repo.upsertMateriasBatch(materiaItems);

      const votacoesUpserted = await this.repo.upsertVotacoesBatch(
        votacoes.map((v) => {
          const ownVote = (v.votos ?? []).find(
            (vt) => Number(vt.codigoParlamentar) === code,
          );
          return {
            codigo_sessao_votacao: Number(v.codigoSessaoVotacao),
            codigo_sessao: v.codigoSessao ? Number(v.codigoSessao) : null,
            codigo_materia: v.codigoMateria ? Number(v.codigoMateria) : null,
            id_processo: v.idProcesso ? Number(v.idProcesso) : null,
            identificacao: v.identificacao ?? null,
            sigla: v.sigla ?? null,
            numero: v.numero != null ? String(v.numero) : null,
            ano: v.ano ? Number(v.ano) : null,
            data_sessao: v.dataSessao ?? null,
            descricao_votacao: v.descricaoVotacao ?? null,
            ementa: v.ementa ?? null,
            resultado: v.resultadoVotacao ?? null,
            voto_senadora:
              ownVote?.siglaVotoParlamentar ?? ownVote?.descricaoVotoParlamentar ?? null,
            total_sim: v.totalVotosSim ?? null,
            total_nao: v.totalVotosNao ?? null,
            total_abstencao: v.totalVotosAbstencao ?? null,
            payload: v,
          };
        }),
      );

      const pronunciamentosUpserted = await this.repo.upsertPronunciamentosBatch(
        discursos.map((d) => ({
          codigo_pronunciamento: Number(d.CodigoPronunciamento),
          data_pronunciamento: d.DataPronunciamento,
          tipo_uso_palavra: d.TipoUsoPalavra?.Descricao ?? d.TipoUsoPalavra?.Sigla ?? null,
          casa_sigla: d.SiglaCasaPronunciamento ?? 'SF',
          partido_na_data: d.SiglaPartidoParlamentarNaData ?? 'REDE',
          uf_na_data: d.UfParlamentarNaData ?? 'CE',
          resumo: d.TextoResumo ?? null,
          indexacao: d.Indexacao ?? null,
          url_texto: d.UrlTexto?.replace(/^http:\/\//i, 'https://') ?? null,
          payload: d,
        })),
      );

      const comissoesUpserted = await this.repo.upsertComissoesBatch(
        comissoes.map((c) => {
          const id = c.IdentificacaoComissao ?? {};
          return {
            codigo_comissao: Number(id.CodigoComissao ?? 0),
            sigla_comissao: String(id.SiglaComissao ?? 'COM'),
            nome_comissao: String(id.NomeComissao ?? 'Comissão'),
            casa_comissao: id.SiglaCasaComissao ?? 'SF',
            participacao: c.DescricaoParticipacao ?? 'Titular',
            data_inicio: c.DataInicio ?? '2027-02-01',
            data_fim: c.DataFim ?? null,
            ativa: !c.DataFim,
            payload: c,
          };
        }),
      );

      await this.cache.invalidate('senado:*');

      return {
        ok: true,
        status: senadora.status,
        codigoParlamentar: code,
        materias: materiasUpserted,
        relatorias: relatorias.length,
        votacoes: votacoesUpserted,
        pronunciamentos: pronunciamentosUpserted,
        comissoes: comissoesUpserted,
      };
    } finally {
      this.running = false;
    }
  }
}
