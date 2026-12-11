import { Module } from '@nestjs/common';

import { AnnotationRepository } from './annotation.repository';

@Module({
  providers: [AnnotationRepository],
  exports: [AnnotationRepository],
})
export class AnnotationsModule {}
