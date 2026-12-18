import { z } from 'zod';
import { CATEGORIES, ROLES } from './enums';

// Overview -----------------------------------------------------------------------------------

const hours = z.number().nullable();

export const adminOverviewQuerySchema = z.object({
  /** One building, or every building when left out. */
  buildingId: z.uuid().optional(),
});

export const adminOverviewSchema = z
  .object({
    people: z.object({
      tenants: z.number().int(),
      technicians: z.number().int(),
      managers: z.number().int(),
      admins: z.number().int(),
      suspended: z.number().int(),
    }),
    requests: z.object({
      open: z.number().int(),
      emergencyOpen: z.number().int(),
      reported30: z.number().int(),
      fixed30: z.number().int(),
    }),
    /** Medians over the last 90 days, in hours. Null when nothing qualifies yet. */
    response: z.object({
      firstResponseHours: hours,
      fixHours: hours,
      /** Share of reports a staff member acted on within 24 hours, 0–1. */
      answeredWithinDay: z.number().nullable(),
    }),
    weekly: z.array(
      z.object({
        weekStart: z.iso.date(),
        reported: z.number().int(),
        fixed: z.number().int(),
        fixHours: hours,
      }),
    ),
    backlogAge: z.object({
      underDay: z.number().int(),
      oneToThree: z.number().int(),
      threeToSeven: z.number().int(),
      overWeek: z.number().int(),
    }),
    buildings: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        units: z.number().int(),
        occupied: z.number().int(),
        technicians: z.number().int(),
        open: z.number().int(),
        fixed30: z.number().int(),
        fixHours: hours,
      }),
    ),
    byCategory: z.array(
      z.object({ category: z.enum(CATEGORIES), reported90: z.number().int(), fixHours: hours }),
    ),
    technicians: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        open: z.number().int(),
        fixed30: z.number().int(),
        fixHours: hours,
      }),
    ),
  })
  .meta({ id: 'AdminOverview' });
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

// People -------------------------------------------------------------------------------------

export const ACCOUNT_STATUSES = ['active', 'disabled'] as const;

export const peopleQuerySchema = z.object({
  role: z.enum(ROLES).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const personSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    phone: z.string().nullable(),
    role: z.enum(ROLES),
    status: z.enum(ACCOUNT_STATUSES),
    /** Building names: a tenant's home, or the buildings a staff member works in. */
    buildings: z.array(z.string()),
    /** A tenant's flat, e.g. "2A". */
    unit: z.string().nullable(),
    joinedAt: z.iso.datetime(),
    /** Last sign-in or session refresh. */
    lastSeenAt: z.iso.datetime().nullable(),
    /** Tenants: reports made. Technicians: jobs open and fixed. */
    requests: z.object({ total: z.number().int(), open: z.number().int() }),
    /** A tenant whose tenancy a manager ended. Their account stays off until a new invite. */
    movedOut: z.boolean(),
    /** Why the caller may not suspend or restore this account, or null when they may. */
    lockedReason: z.string().nullable(),
  })
  .meta({ id: 'Person' });
export type Person = z.infer<typeof personSchema>;

export const peoplePageSchema = z
  .object({
    items: z.array(personSchema),
    total: z.number().int(),
    pageSize: z.number().int(),
    counts: z.object({
      all: z.number().int(),
      tenant: z.number().int(),
      technician: z.number().int(),
      manager: z.number().int(),
      admin: z.number().int(),
    }),
  })
  .meta({ id: 'PeoplePage' });
export type PeoplePage = z.infer<typeof peoplePageSchema>;

export const accountAccessBodySchema = z
  .object({ status: z.enum(ACCOUNT_STATUSES) })
  .meta({ id: 'AccountAccessBody' });

// Activity -----------------------------------------------------------------------------------

export const AUDIT_ACTIONS = [
  'ai_settings_changed',
  'account_suspended',
  'account_restored',
  'tenant_invited',
  'invite_revoked',
  'tenancy_ended',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const activityQuerySchema = z.object({
  kind: z.enum(['requests', 'accounts', 'settings']).optional(),
  /** The previous page's `nextBefore`: items older than its last one. */
  before: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      'Use the nextBefore value of the previous page',
    )
    .refine((v) => !Number.isNaN(Date.parse(v.split('|')[0]?.replace(' ', 'T') ?? '')), {
      message: 'Use the nextBefore value of the previous page',
    })
    .optional(),
});

export const consoleActivityItemSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['requests', 'accounts', 'settings']),
    /** A request event type (created, assigned, …) or an audit action. */
    action: z.string(),
    at: z.iso.datetime(),
    actor: z.object({ name: z.string(), role: z.enum(ROLES) }).nullable(),
    request: z.object({ id: z.uuid(), ref: z.string(), title: z.string() }).nullable(),
    /** Who an account change or invite was about. */
    subject: z.string().nullable(),
    /** Short detail: the new status, assignee, or changed setting. Never message text. */
    detail: z.string().nullable(),
    internal: z.boolean(),
  })
  .meta({ id: 'ConsoleActivityItem' });
export type ConsoleActivityItem = z.infer<typeof consoleActivityItemSchema>;

export const activityPageSchema = z
  .object({ items: z.array(consoleActivityItemSchema), nextBefore: z.string().nullable() })
  .meta({ id: 'ActivityPage' });
export type ActivityPage = z.infer<typeof activityPageSchema>;
