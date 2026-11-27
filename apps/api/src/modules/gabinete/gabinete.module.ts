import { Body, Controller, Get, Module, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public, AdminGuard } from '../../infra/auth';
import { SenadoModule } from '../senado/senado.module';
import { GabineteService } from './gabinete.service';

@ApiTags('gabinete-v2')
@Controller()
export class GabineteController {
  constructor(private readonly service: GabineteService) {}

  @Get('search')
  @ApiQuery({ name: 'q', required: true })
  @ApiQuery({ name: 'limit', required: false })
  search(@Query('q') q = '', @Query('limit') limit?: string) {
    return this.service.globalSearch(q, limit ? Number(limit) : 6);
  }

  @Get('painel/overview')
  painelOverview() {
    return this.service.painelOverview();
  }

  @Get('territorio/overview')
  territorioOverview() {
    return this.service.territorioOverview();
  }

  @Get('territorio/municipios/:ibgeOrId')
  municipioDossier(@Param('ibgeOrId') ibgeOrId: string) {
    return this.service.getMunicipalityDossier(ibgeOrId);
  }

  @Post('territorio/tse/import')
  @Public()
  @UseGuards(AdminGuard)
  importTse(
    @Body()
    body: {
      csv?: string;
      rows?: Array<Record<string, any>>;
      defaultYear?: number;
      defaultOffice?: 'senador' | 'deputado_federal';
      candidateFilter?: string;
      source?: string;
    },
  ) {
    return this.service.importTseResults(body);
  }
}

@Module({
  imports: [SenadoModule],
  controllers: [GabineteController],
  providers: [GabineteService],
  exports: [GabineteService],
})
export class GabineteModule {}
