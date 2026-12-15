import { Module } from '@nestjs/common';

import { AnnotationRepository } from './annotation.repository';
import { AnnotationsBatchController } from './annotations-batch.controller';
import { AnnotationsController } from './annotations.controller';
import { AnnotationsService } from './annotations.service';

@Module({
  controllers: [AnnotationsController, AnnotationsBatchController],
  providers: [AnnotationRepository, AnnotationsService],
  exports: [AnnotationRepository],
})
export class AnnotationsModule {}
