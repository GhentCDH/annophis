import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import type { Annotation, AnnotationPage } from '@annophis/contracts';
import { ServiceAuthGuard } from '@annophis/service-auth';

import { UuidParamPipe } from '../common';
import { CurrentUser } from '../auth/current-user.decorator';

import {
  AnnotationDto,
  CreateAnnotationDto,
  ListAnnotationsQueryDto,
  PatchAnnotationDto,
  ReplaceAnnotationDto,
} from './annotation.dto';
import { AnnotationsService } from './annotations.service';
import { toEtag } from './etag';

/** Every route needs a gateway token (users) or an API key (services): 401 otherwise. */
@ApiTags('annotations')
@ApiSecurity('api-key')
@UseGuards(ServiceAuthGuard)
@Controller('annotations')
export class AnnotationsController {
  constructor(@Inject(AnnotationsService) private readonly annotations: AnnotationsService) {}

  @Post()
  @ApiOkResponse({ type: AnnotationDto })
  async create(
    @Body() dto: CreateAnnotationDto,
    @CurrentUser() user: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Annotation> {
    const { annotation, created } = await this.annotations.create(dto, user);
    res.status(created ? 201 : 200).setHeader('ETag', toEtag(annotation.revision));
    // Relative reference: resolves correctly both directly and behind the gateway's /api/ms-annotation prefix.
    if (created) res.setHeader('Location', `annotations/${annotation.id}`);
    return annotation;
  }

  @Get()
  list(@Query() query: ListAnnotationsQueryDto, @CurrentUser() user: string): Promise<AnnotationPage> {
    return this.annotations.list(query, user);
  }

  @Get(':id')
  @ApiOkResponse({ type: AnnotationDto })
  async get(
    @Param('id', UuidParamPipe) id: string,
    @CurrentUser() user: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Annotation> {
    const annotation = await this.annotations.get(id, user);
    res.setHeader('ETag', toEtag(annotation.revision));
    return annotation;
  }

  @Put(':id')
  @ApiOkResponse({ type: AnnotationDto })
  async replace(
    @Param('id', UuidParamPipe) id: string,
    @Body() dto: ReplaceAnnotationDto,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentUser() user: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Annotation> {
    const annotation = await this.annotations.replace(id, dto, ifMatch, user);
    res.setHeader('ETag', toEtag(annotation.revision));
    return annotation;
  }

  @Patch(':id')
  @ApiOkResponse({ type: AnnotationDto })
  async patch(
    @Param('id', UuidParamPipe) id: string,
    @Body() dto: PatchAnnotationDto,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentUser() user: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Annotation> {
    const annotation = await this.annotations.patch(id, dto, ifMatch, user);
    res.setHeader('ETag', toEtag(annotation.revision));
    return annotation;
  }

  @Delete(':id')
  @HttpCode(204)
  async delete(
    @Param('id', UuidParamPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentUser() user: string,
  ): Promise<void> {
    await this.annotations.delete(id, ifMatch, user);
  }
}
