import { Controller, Get, Post, Query, UseGuards, Injectable, Module } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { CacheService } from '../../infra/cache/cache.service';
import { Public, AdminGuard } from '../../infra/auth';
import { SenadoApiClient } from './senado-api.client';
import { SenadoRepository, SenadoMateriasFilter } from './senado.repository';
import { SenadoIngestion } from './senado.ingestion';

@Injectable()
export class SenadoService {
  constructor(
    private readonly client: SenadoApiClient,
    private readonly repo: SenadoRepository,
    private readonly cache: CacheService,
  ) {}

  async summary() {
    return this.cache.wrap('senado:summary', 300, async () => {
      const [parlamentar, counts] = await Promise.all([
        this.client.resolveSenadora(),
        this.repo.summary(),
      ]);
      return {
        parlamentar,
        mandate: '2027–2035',
        counts,
      };
    });
  }

  listMaterias(filter: SenadoMateriasFilter) {
    const key = `senado:materias:${JSON.stringify(filter)}`;
    return this.cache.wrap(key, 120, () => this.repo.listMaterias(filter));
  }

  listVotacoes(limit?: number, offset?: number, search?: string) {
    const key = `senado:votacoes:${limit ?? 50}:${offset ?? 0}:${search ?? ''}`;
    return this.cache.wrap(key, 120, () => this.repo.listVotacoes(limit, offset, search));
  }

  listPronunciamentos(limit?: number, offset?: number, search?: string) {
    const key = `senado:pron:${limit ?? 50}:${offset ?? 0}:${search ?? ''}`;
    return this.cache.wrap(key, 120, () => this.repo.listPronunciamentos(limit, offset, search));
  }

  listComissoes(ativasOnly = false) {
    return this.cache.wrap(`senado:comissoes:${ativasOnly}`, 300, () =>
      this.repo.listComissoes(ativasOnly),
    );
  }
}

@ApiTags('senado')
@Controller('senado')
export class SenadoController {
  constructor(
    private readonly service: SenadoService,
    private readonly ingestion: SenadoIngestion,
  ) {}

  @Get('summary')
  summary() {
    return this.service.summary();
  }

  @Get('materias')
  @ApiQuery({ name: 'papel',      required: false })
  @ApiQuery({ name: 'sigla',      required: false })
  @ApiQuery({ name: 'ano',        required: false })
  @ApiQuery({ name: 'tramitando', required: false })
  @ApiQuery({ name: 'sector',     required: false })
  @ApiQuery({ name: 'search',     required: false })
  @ApiQuery({ name: 'limit',      required: false })
  @ApiQuery({ name: 'offset',     required: false })
  materias(
    @Query('papel')      papel?: string,
    @Query('sigla')      sigla?: string,
    @Query('ano')        ano?: string,
    @Query('tramitando') tramitando?: string,
    @Query('sector')     sector?: string,
    @Query('search')     search?: string,
    @Query('limit')      limit?: string,
    @Query('offset')     offset?: string,
  ) {
    return this.service.listMaterias({
      papel,
      sigla,
      ano: ano ? Number(ano) : undefined,
      tramitando:
        tramitando === 'true' ? true : tramitando === 'false' ? false : undefined,
      sector,
      search,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
    });
  }

  @Get('votacoes')
  votacoes(
    @Query('limit')  limit?: string,
    @Query('offset') offset?: string,
    @Query('search') search?: string,
  ) {
    return this.service.listVotacoes(
      limit ? Number(limit) : 50,
      offset ? Number(offset) : 0,
      search,
    );
  }

  @Get('pronunciamentos')
  pronunciamentos(
    @Query('limit')  limit?: string,
    @Query('offset') offset?: string,
    @Query('search') search?: string,
  ) {
    return this.service.listPronunciamentos(
      limit ? Number(limit) : 50,
      offset ? Number(offset) : 0,
      search,
    );
  }

  @Get('comissoes')
  comissoes(@Query('ativas') ativas?: string) {
    return this.service.listComissoes(ativas === 'true');
  }

  @Post('sync')
  @Public()
  @UseGuards(AdminGuard)
  sync() {
    return this.ingestion.syncAll();
  }
}

@Module({
  controllers: [SenadoController],
  providers: [SenadoApiClient, SenadoRepository, SenadoIngestion, SenadoService],
  exports: [SenadoApiClient, SenadoRepository, SenadoIngestion, SenadoService],
})
export class SenadoModule {}
