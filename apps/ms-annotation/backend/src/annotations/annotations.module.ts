import { Module } from '@nestjs/common';

import { AnnotationRepository } from './annotation.repository';
import { AnnotationsController } from './annotations.controller';
import { AnnotationsService } from './annotations.service';

@Module({
  controllers: [AnnotationsController],
  providers: [AnnotationRepository, AnnotationsService],
  exports: [AnnotationRepository],
})
export class AnnotationsModule {}
