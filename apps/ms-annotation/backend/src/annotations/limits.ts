import type { AnnotationInput } from '@annophis/contracts';

import type { Env } from '../config/env.schema';

/** D34 size limits for one annotation (configurable through env). */
export type Limits = { bodyBytes: number; targets: number; selectorsPerTarget: number; selectorBytes: number; refs: number };

export type LimitError = { pointer: string; code: 'too-large' | 'too-many'; message: string };

export const limitsFrom = (
  env: Pick<Env, 'LIMIT_BODY_BYTES' | 'LIMIT_TARGETS' | 'LIMIT_SELECTORS_PER_TARGET' | 'LIMIT_SELECTOR_BYTES' | 'LIMIT_REFS'>,
): Limits => ({
  bodyBytes: env.LIMIT_BODY_BYTES,
  targets: env.LIMIT_TARGETS,
  selectorsPerTarget: env.LIMIT_SELECTORS_PER_TARGET,
  selectorBytes: env.LIMIT_SELECTOR_BYTES,
  refs: env.LIMIT_REFS,
});

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf8');

/** Every limit the annotation breaks, with a pointer to the field, in field order. Empty when it fits. */
export const checkLimits = (input: AnnotationInput, limits: Limits): LimitError[] => {
  const errors: LimitError[] = [];
  if (bytesOf(input.body) > limits.bodyBytes) {
    errors.push({ pointer: '/body', code: 'too-large', message: `the body is larger than ${limits.bodyBytes} bytes` });
  }
  if (input.targets.length > limits.targets) {
    errors.push({ pointer: '/targets', code: 'too-many', message: `more than ${limits.targets} targets` });
  }
  input.targets.forEach((target, index) => {
    const selectors = target.selectors ?? [];
    if (selectors.length > limits.selectorsPerTarget) {
      errors.push({ pointer: `/targets/${index}/selectors`, code: 'too-many', message: `more than ${limits.selectorsPerTarget} selectors` });
    } else if (bytesOf(selectors) > limits.selectorBytes) {
      errors.push({ pointer: `/targets/${index}/selectors`, code: 'too-large', message: `selectors larger than ${limits.selectorBytes} bytes` });
    }
  });
  if (input.refs.length > limits.refs) {
    errors.push({ pointer: '/refs', code: 'too-many', message: `more than ${limits.refs} refs` });
  }
  return errors;
};
