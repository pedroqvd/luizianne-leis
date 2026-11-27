import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CamaraApiClient } from '../ingestion/camara-api.client';
import { DeputyRepository } from '../core/repositories/deputy.repository';
import { CeapRepository } from './ceap.repository';
import { CacheService } from '../../infra/cache/cache.service';

@Injectable()
export class CeapIngestion {
  private readonly logger = new Logger(CeapIngestion.name);
  private running = false;

  constructor(
    private readonly api: CamaraApiClient,
    private readonly deputies: DeputyRepository,
    private readonly repo: CeapRepository,
    private readonly cache: CacheService,
  ) {}

  /** Sincroniza CEAP do ano corrente + ano anterior — roda mensalmente. */
  @Cron(process.env.CEAP_CRON ?? '0 4 1 * *')
  async syncRecent() {
    const anoInicio = new Date().getFullYear() - 1;
    return this.sync(anoInicio);
  }

  /** Backfill histórico desde 2003 (primeiro mandato) — admin-triggered. */
  async syncHistorical() {
    return this.sync(2003);
  }

  async sync(anoInicio: number): Promise<{ inserted: number; errors: number }> {
    if (this.running) {
      this.logger.warn('CEAP ingestion already running — skipping');
      return { inserted: 0, errors: 0 };
    }
    this.running = true;

    let inserted = 0;
    let errors = 0;

    try {
      const externalId = Number(process.env.TARGET_DEPUTY_EXTERNAL_ID ?? 178866);
      let deputy = await this.deputies.findByExternalId(externalId);
      if (!deputy) {
        const raw = await this.api.getDeputy(externalId).catch(() => null);
        const status = raw?.ultimoStatus;
        deputy = await this.deputies.upsert({
          external_id: externalId,
          name: status?.nome ?? raw?.nomeCivil ?? 'Luizianne Lins',
          party: status?.siglaPartido ?? 'REDE',
          state: status?.siglaUf ?? 'CE',
          photo_url: status?.urlFoto ?? undefined,
          payload: raw ?? null,
        });
      }

      this.logger.log(`CEAP sync start: externalId=${externalId} anoInicio=${anoInicio}`);
      const buffer: Record<string, any>[] = [];
      for await (const item of this.api.iterDeputyExpenses(externalId, anoInicio)) {
        buffer.push(item);
        if (buffer.length >= 100) {
          const batch = buffer.splice(0, buffer.length);
          const res = await this.repo.upsertBatch(deputy.id, batch, 'CD');
          inserted += res.upserted;
          errors += res.errors;
        }
      }
      if (buffer.length > 0) {
        const res = await this.repo.upsertBatch(deputy.id, buffer, 'CD');
        inserted += res.upserted;
        errors += res.errors;
      }
      await this.cache.invalidate('ceap:*');
    } finally {
      this.running = false;
    }

    this.logger.log(`CEAP sync done — ${inserted} upserted, ${errors} errors`);
    return { inserted, errors };
  }
}
