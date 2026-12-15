import { z } from 'zod';

/** Platform-wide status code (D30), e.g. 'suggested', 'accepted'. */
export const statusCode = z.string().regex(/^[a-z][a-z0-9-]*$/, 'must be a lowercase status code, e.g. accepted');
