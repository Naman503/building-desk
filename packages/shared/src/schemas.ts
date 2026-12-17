import { z } from 'zod';
import {
  BEST_TIMES,
  BUILDING_STYLES,
  CATEGORIES,
  REQUEST_STATUSES,
  ROLES,
  URGENCIES,
} from './enums';

/** Trimmed text with messages a person can act on, e.g. "Use at least 10 characters". */
const trimmed = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min, min === 1 ? 'This cannot be empty' : `Use at least ${min} characters`)
    .max(max, `Use at most ${max} characters`);

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** Long passphrases are encouraged; the upper bound protects the hasher. */
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((p) => /[a-zA-Z]/.test(p) && /[0-9\W_]/.test(p), {
    message: 'Mix letters with numbers or symbols',
  });

// Auth -----------------------------------------------------------------------

export const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const acceptInviteBodySchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8}$/, 'Invite codes are 8 letters and numbers'),
  email: emailSchema,
  password: passwordSchema,
});

export const userSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  unit: z
    .object({
      id: z.uuid(),
      label: z.string(),
      buildingName: z.string(),
      /** Defaults for profiles the app saved before buildings had a style. */
      buildingStyle: z.enum(BUILDING_STYLES).default('block'),
    })
    .nullable(),
  buildingIds: z.array(z.uuid()),
});
export type User = z.infer<typeof userSchema>;

export const tokenResponseSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: z.iso.datetime(),
  refreshToken: z.string().optional(),
  user: userSchema,
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

// Requests -------------------------------------------------------------------

export const createRequestBodySchema = z.object({
  title: trimmed(3, 120),
  description: trimmed(10, 2000),
  category: z.enum(CATEGORIES),
  urgency: z.enum(URGENCIES),
  /** Where in the unit, e.g. "Kitchen sink". Optional. */
  location: trimmed(1, 120).optional(),
  /** The technician may come in with the building key when the tenant is out. */
  entryAllowed: z.boolean().optional(),
  bestTime: z.enum(BEST_TIMES).optional(),
});
export type CreateRequestBody = z.infer<typeof createRequestBodySchema>;

/** Access details are given once, when reporting; edits cover the report itself. */
export const updateRequestBodySchema = createRequestBodySchema
  .omit({ entryAllowed: true, bestTime: true })
  .partial();
export type UpdateRequestBody = z.infer<typeof updateRequestBodySchema>;

export const listRequestsQuerySchema = z.object({
  status: z
    .union([z.enum(REQUEST_STATUSES), z.literal('active')])
    .optional()
    .describe('A status, or "active" for every status still being worked on'),
  urgency: z
    .union([z.enum(URGENCIES), z.literal('urgent')])
    .optional()
    .describe('An urgency, or "urgent" for high and emergency together'),
  category: z.enum(CATEGORIES).optional(),
  assigneeId: z.union([z.uuid(), z.literal('unassigned')]).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListRequestsQuery = z.infer<typeof listRequestsQuerySchema>;

/** An IANA time zone name the runtime knows, such as "Asia/Kolkata". */
export const timeZoneSchema = z
  .string()
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone');

export const dashboardQuerySchema = z.object({
  tz: timeZoneSchema.default('UTC').describe('Time zone for the daily trend, e.g. Asia/Kolkata'),
});

export const transitionBodySchema = z.object({
  to: z.enum(REQUEST_STATUSES),
  note: trimmed(1, 1000).optional(),
});

export const assignBodySchema = z.object({
  assigneeId: z.uuid(),
  note: trimmed(1, 1000).optional(),
});

export const commentBodySchema = z.object({
  body: trimmed(1, 2000),
  /** Staff-only notes are hidden from tenants. Ignored for tenants. */
  internal: z.boolean().default(false),
});

// Invites --------------------------------------------------------------------

export const createInviteBodySchema = z.object({
  unitId: z.uuid(),
  name: trimmed(1, 100),
  email: emailSchema,
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number')
    .optional(),
});
