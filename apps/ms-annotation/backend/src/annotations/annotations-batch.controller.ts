import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';

import type { BatchResponse } from '@annophis/contracts';
import { ServiceAuthGuard } from '@annophis/service-auth';

import { CurrentUser } from '../auth/current-user.decorator';

import { BatchRequestDto, BatchResponseDto } from './annotation.dto';
import { AnnotationsService } from './annotations.service';

/**
 * POST /annotations:batch (design §4, custom-method style). Its own controller without a prefix, so the
 * escaped colon stays part of one path segment instead of becoming `/annotations/:batch`.
 */
@ApiTags('annotations')
@ApiSecurity('api-key')
@UseGuards(ServiceAuthGuard)
@Controller()
export class AnnotationsBatchController {
  constructor(@Inject(AnnotationsService) private readonly annotations: AnnotationsService) {}

  @Post('annotations\\:batch')
  @HttpCode(200)
  @ApiOkResponse({ type: BatchResponseDto })
  batch(@Body() dto: BatchRequestDto, @CurrentUser() user: string): Promise<BatchResponse> {
    return this.annotations.batch(dto.items, user);
  }
}
