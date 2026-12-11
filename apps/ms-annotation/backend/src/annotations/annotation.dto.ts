import { createZodDto } from 'nestjs-zod';

import { annotationSchema, createAnnotationSchema } from '@annophis/contracts';

export class CreateAnnotationDto extends createZodDto(createAnnotationSchema) {}
export class AnnotationDto extends createZodDto(annotationSchema) {}
