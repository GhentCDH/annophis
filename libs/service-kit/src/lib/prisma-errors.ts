import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { catchError, throwError } from 'rxjs';

/**
 * Maps Prisma's known request errors to HTTP errors: P2025 (record not found) → 404, P2002 (unique) → 409,
 * P2003 (foreign key) → 422. Anything else passes through unchanged.
 */
export const toHttpError = (e: unknown) => {
  switch ((e as { code?: unknown } | null)?.code) {
    case 'P2025':
      return new NotFoundException('not found');
    case 'P2002':
      return new ConflictException('already exists');
    case 'P2003':
      return new UnprocessableEntityException('a referenced record does not exist');
    default:
      return e;
  }
};

/** Global interceptor (registered by AnnophisServiceModule) that applies `toHttpError`. */
@Injectable()
export class PrismaErrorInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(catchError((e: unknown) => throwError(() => toHttpError(e))));
  }
}
