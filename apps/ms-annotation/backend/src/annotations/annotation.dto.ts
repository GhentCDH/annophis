import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  annotationInputSchema,
  annotationSchema,
  batchRequestSchema,
  batchResponseSchema,
  createAnnotationSchema,
  listAnnotationsQuerySchema,
} from '@annophis/contracts';

export class CreateAnnotationDto extends createZodDto(createAnnotationSchema) {}
export class AnnotationDto extends createZodDto(annotationSchema) {}
export class ReplaceAnnotationDto extends createZodDto(annotationInputSchema) {}
/** Any JSON object; validated after merging (RFC 7396). */
export class PatchAnnotationDto extends createZodDto(z.looseObject({})) {}
export class ListAnnotationsQueryDto extends createZodDto(listAnnotationsQuerySchema) {}
export class BatchRequestDto extends createZodDto(batchRequestSchema) {}
export class BatchResponseDto extends createZodDto(batchResponseSchema) {}
