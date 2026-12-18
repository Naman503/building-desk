import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';

/**
 * Errors follow RFC 9457 (application/problem+json).
 * `code` is a stable machine-readable identifier the apps switch on.
 */
export const problemSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    code: z.string(),
    detail: z.string().optional(),
    errors: z
      .array(z.object({ path: z.string(), message: z.string() }))
      .optional()
      .describe('Field-level validation errors'),
    requestId: z.string().optional(),
  })
  .meta({ id: 'Problem' });
export type Problem = z.infer<typeof problemSchema>;

export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly errors?: Problem['errors'],
  ) {
    super(message);
  }
}

export const badRequest = (code: string, message: string) => new HttpError(400, code, message);
export const unauthorized = (code = 'unauthenticated', message = 'Sign in to continue') =>
  new HttpError(401, code, message);
export const forbidden = (message = 'Your role cannot do this') =>
  new HttpError(403, 'forbidden', message);
/** Also used for records that exist but belong to someone else, so their existence is not revealed. */
export const notFound = (what = 'Resource') => new HttpError(404, 'not_found', `${what} not found`);
export const conflict = (code: string, message: string) => new HttpError(409, code, message);

export function problemResponse(c: Context, err: HttpError) {
  const body: Problem = {
    type: `urn:building-desk:problem:${err.code}`,
    title: err.message,
    status: err.status,
    code: err.code,
    ...(err.errors ? { errors: err.errors } : {}),
    requestId: c.get('requestId'),
  };
  return c.body(JSON.stringify(body), err.status, {
    'Content-Type': 'application/problem+json',
  });
}

export function validationError(issues: z.core.$ZodIssue[]) {
  return new HttpError(
    400,
    'validation_failed',
    'Some fields are invalid',
    issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message })),
  );
}

/** Reusable OpenAPI response entries for the common errors. */
export const problemResponses = (...statuses: (keyof typeof PROBLEM_DESCRIPTIONS)[]) =>
  Object.fromEntries(
    statuses.map((s) => [
      s,
      {
        description: PROBLEM_DESCRIPTIONS[s],
        content: { 'application/problem+json': { schema: problemSchema } },
      },
    ]),
  );

const PROBLEM_DESCRIPTIONS = {
  400: 'Invalid input',
  401: 'Not signed in, or the token is invalid or expired',
  403: 'Signed in, but this role may not do this',
  404: 'Not found, or not visible to you',
  409: 'Conflicts with the current state',
  413: 'Payload too large',
  415: 'Unsupported media type',
  422: 'Idempotency key reused with a different body',
  429: 'Too many requests',
  502: 'The AI provider did not answer in time or gave an unusable answer',
  503: 'Temporarily unavailable; retry after the Retry-After delay',
} as const;
