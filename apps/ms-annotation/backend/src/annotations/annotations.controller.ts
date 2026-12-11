import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';

import type { Annotation } from '@annophis/contracts';
import { ServiceAuthGuard } from '@annophis/service-auth';

import { CurrentUser } from '../auth/current-user.decorator';

import { CreateAnnotationDto } from './annotation.dto';
import { AnnotationsService } from './annotations.service';
import { toEtag } from './etag';

/** Every route needs a gateway token (users) or an API key (services): 401 otherwise. */
@UseGuards(ServiceAuthGuard)
@Controller('annotations')
export class AnnotationsController {
  constructor(@Inject(AnnotationsService) private readonly annotations: AnnotationsService) {}

  @Post()
  async create(
    @Body() dto: CreateAnnotationDto,
    @CurrentUser() user: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Annotation> {
    const { annotation, created } = await this.annotations.create(dto, user);
    res.status(created ? 201 : 200).setHeader('ETag', toEtag(annotation.revision));
    if (created) res.setHeader('Location', `/annotations/${annotation.id}`);
    return annotation;
  }

  @Get(':id')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Annotation> {
    const annotation = await this.annotations.get(id, user);
    res.setHeader('ETag', toEtag(annotation.revision));
    return annotation;
  }
}
