import { HttpException } from '@nestjs/common';
import { ZodValidationException } from 'nestjs-zod';
import type { ZodError } from 'zod';

import { toJsonPointer } from './json-pointer';
import { ProblemException } from './problem.exception';

export const PROBLEM_TYPE_PREFIX = 'urn:annophis:problem:';

export type ProblemDetails = {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  [extension: string]: unknown;
};

const STATUS_TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  410: 'Gone',
  412: 'Precondition Failed',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  428: 'Precondition Required',
  503: 'Service Unavailable',
};

type HttpLikeError = Error & { status: number; expose?: boolean };

/** Errors from Express middleware (e.g. body-parser) carry a numeric 4xx `status`. */
const isHttpLikeError = (error: unknown): error is HttpLikeError => {
  const status = (error as Partial<HttpLikeError> | undefined)?.status;
  return error instanceof Error && typeof status === 'number' && status >= 400 && status < 500;
};

/** Any thrown value → an RFC 9457 problem document. Unknown errors become a bare 500 (no internals leak). */
export const toProblemDetails = (exception: unknown, instance?: string): ProblemDetails => {
  const withInstance = instance ? { instance } : {};

  if (exception instanceof ProblemException) {
    const { status, type, title, detail, extensions } = exception.problem;
    return {
      type: PROBLEM_TYPE_PREFIX + type,
      title,
      status,
      ...(detail ? { detail } : {}),
      ...withInstance,
      ...extensions,
    };
  }

  if (exception instanceof ZodValidationException) {
    const error = exception.getZodError() as ZodError;
    return {
      type: PROBLEM_TYPE_PREFIX + 'validation-failed',
      title: 'Validation failed',
      status: 422,
      ...withInstance,
      errors: error.issues.map((issue) => ({
        pointer: toJsonPointer(issue.path),
        code: issue.code,
        message: issue.message,
      })),
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const response = exception.getResponse();
    const error = typeof response === 'object' && response !== null ? (response as { error?: unknown }).error : undefined;
    const title = typeof error === 'string' ? error : (STATUS_TITLES[status] ?? exception.name);
    return { type: 'about:blank', title, status, detail: exception.message, ...withInstance };
  }

  if (isHttpLikeError(exception)) {
    return {
      type: 'about:blank',
      title: STATUS_TITLES[exception.status] ?? 'Bad Request',
      status: exception.status,
      detail: exception.message,
      ...withInstance,
    };
  }

  return { type: 'about:blank', title: 'Internal Server Error', status: 500, ...withInstance };
};
