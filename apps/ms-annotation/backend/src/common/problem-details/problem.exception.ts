import { HttpException } from '@nestjs/common';

export type ProblemOptions = {
  status: number;
  /** Short slug, e.g. 'annotation-exists'; becomes urn:annophis:problem:<slug>. */
  type: string;
  title: string;
  detail?: string;
  /** Extra members added to the problem document, e.g. { currentRevision: 3 }. */
  extensions?: Record<string, unknown>;
};

/** An HTTP error that is rendered as an RFC 9457 problem document. */
export class ProblemException extends HttpException {
  constructor(readonly problem: ProblemOptions) {
    super(problem.detail ?? problem.title, problem.status);
  }
}
