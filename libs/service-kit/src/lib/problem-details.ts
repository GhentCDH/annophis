import { Catch, HttpException, Logger } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';

/**
 * RFC 9457 problem documents, in the same shape as ms-annotation's: `type` is `urn:annophis:problem:<slug>` or
 * `about:blank`, and extensions (like `errors`) sit next to the standard members.
 */
export const PROBLEM_TYPE_PREFIX = 'urn:annophis:problem:';

export type ProblemDetails = {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  [extension: string]: unknown;
};

export type ProblemOptions = {
  status: number;
  /** Short slug, e.g. 'validation-failed'; becomes urn:annophis:problem:<slug>. */
  type: string;
  title: string;
  detail?: string;
  /** Extra members added to the problem document, e.g. { errors: [...] }. */
  extensions?: Record<string, unknown>;
};

/** An HTTP error that is rendered as an RFC 9457 problem document with its own type. */
export class ProblemException extends HttpException {
  constructor(readonly problem: ProblemOptions) {
    super(problem.detail ?? problem.title, problem.status);
  }
}

const STATUS_TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Content Too Large',
  422: 'Unprocessable Content',
  503: 'Service Unavailable',
};

/** Any thrown value → a problem document. Unknown errors become a bare 500, so no internals leak. */
export const toProblemDetails = (exception: unknown, instance?: string): ProblemDetails => {
  const withInstance = instance ? { instance } : {};

  if (exception instanceof ProblemException) {
    const { status, type, title, detail, extensions } = exception.problem;
    return { type: PROBLEM_TYPE_PREFIX + type, title, status, ...(detail ? { detail } : {}), ...withInstance, ...extensions };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return { type: 'about:blank', title: STATUS_TITLES[status] ?? exception.name, status, detail: exception.message, ...withInstance };
  }

  return { type: 'about:blank', title: 'Internal Server Error', status: 500, ...withInstance };
};

/** Renders every error as application/problem+json. Global in every service (AnnophisServiceModule). */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly log = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<{ originalUrl?: string }>();
    const res = http.getResponse<{
      status: (code: number) => { type: (t: string) => { json: (body: unknown) => void } };
    }>();
    const problem = toProblemDetails(exception, req.originalUrl);
    if (problem.status >= 500) this.log.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(problem.status).type('application/problem+json').json(problem);
  }
}
