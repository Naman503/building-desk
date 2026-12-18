import { z } from 'zod';
import {
  BEST_TIMES,
  CATEGORIES,
  PHOTO_STATUSES,
  REQUEST_STATUSES,
  ROLES,
  URGENCIES,
} from './enums';

const person = z.object({ id: z.uuid(), name: z.string() });

export const requestSummarySchema = z
  .object({
    id: z.uuid(),
    /** Human-friendly reference, e.g. "BD-1042". */
    ref: z.string(),
    title: z.string(),
    category: z.enum(CATEGORIES),
    urgency: z.enum(URGENCIES),
    status: z.enum(REQUEST_STATUSES),
    location: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    /** When the team marked it fixed; null until then. */
    resolvedAt: z.iso.datetime().nullable(),
    building: z.object({ id: z.uuid(), name: z.string() }),
    unit: z.object({ id: z.uuid(), label: z.string() }),
    tenant: person,
    assignee: person.nullable(),
    duplicateOf: z.object({ id: z.uuid(), ref: z.string() }).nullable(),
    attachmentCount: z.number().int(),
  })
  .meta({ id: 'RequestSummary' });
export type RequestSummary = z.infer<typeof requestSummarySchema>;

export const requestEventSchema = z
  .object({
    id: z.uuid(),
    type: z.enum([
      'created',
      'updated',
      'assigned',
      'status_changed',
      'comment',
      'attachment_added',
      'marked_duplicate',
    ]),
    createdAt: z.iso.datetime(),
    actor: z.object({ id: z.uuid(), name: z.string(), role: z.enum(ROLES) }).nullable(),
    /** Staff-only notes. Never sent to tenants. */
    internal: z.boolean(),
    data: z.record(z.string(), z.unknown()),
  })
  .meta({ id: 'RequestEvent' });
export type RequestEvent = z.infer<typeof requestEventSchema>;

export const attachmentSchema = z
  .object({
    id: z.uuid(),
    /** Processing photos cannot be viewed yet; a live update follows when they are ready. */
    status: z.enum(PHOTO_STATUSES),
    width: z.number().int(),
    height: z.number().int(),
    createdAt: z.iso.datetime(),
    uploadedBy: person,
  })
  .meta({ id: 'Attachment' });
export type Attachment = z.infer<typeof attachmentSchema>;

export const requestDetailSchema = requestSummarySchema
  .extend({
    description: z.string(),
    /** Contact details are only included for managers. */
    tenant: person.extend({
      email: z.string().optional(),
      phone: z.string().nullable().optional(),
    }),
    /** What the caller may do next, computed by the server from role and status. */
    allowedTransitions: z.array(z.enum(REQUEST_STATUSES)),
    canAssign: z.boolean(),
    canEdit: z.boolean(),
    events: z.array(requestEventSchema),
    /** Photos, oldest first. Served by GET /v1/requests/{id}/attachments/{attachmentId}. */
    attachments: z.array(attachmentSchema),
    canAddPhotos: z.boolean(),
    /** How the technician can get in, as the tenant said when reporting. */
    access: z.object({
      /** Null for requests reported before the app asked. */
      entryAllowed: z.boolean().nullable(),
      bestTime: z.enum(BEST_TIMES).nullable(),
    }),
  })
  .meta({ id: 'RequestDetail' });
export type RequestDetail = z.infer<typeof requestDetailSchema>;

export const requestListSchema = z
  .object({
    items: z.array(requestSummarySchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'RequestList' });
export type RequestList = z.infer<typeof requestListSchema>;

export const staffMemberSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    role: z.enum(ROLES),
    activeAssignments: z.number().int(),
  })
  .meta({ id: 'StaffMember' });
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const statsSchema = z
  .object({
    byStatus: z.record(z.enum(REQUEST_STATUSES), z.number().int()),
    activeByUrgency: z.record(z.enum(URGENCIES), z.number().int()),
    unassigned: z.number().int(),
    medianResolutionHours: z.number().nullable(),
  })
  .meta({ id: 'Stats' });
export type Stats = z.infer<typeof statsSchema>;

export const unitSchema = z
  .object({
    id: z.uuid(),
    label: z.string(),
    building: z.object({ id: z.uuid(), name: z.string() }),
    tenant: z
      .object({ id: z.uuid(), name: z.string(), email: z.string(), phone: z.string().nullable() })
      .nullable(),
    pendingInvite: z
      .object({ id: z.uuid(), name: z.string(), email: z.string(), expiresAt: z.iso.datetime() })
      .nullable(),
  })
  .meta({ id: 'Unit' });
export type Unit = z.infer<typeof unitSchema>;

export const inviteSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    unit: z.object({ id: z.uuid(), label: z.string(), buildingName: z.string() }),
    expiresAt: z.iso.datetime(),
    status: z.enum(['pending', 'used', 'expired', 'revoked']),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Invite' });
export type Invite = z.infer<typeof inviteSchema>;

export const createdInviteSchema = inviteSchema
  .extend({
    /** Shown once. Only a hash is stored. */
    code: z.string(),
  })
  .meta({ id: 'CreatedInvite' });

export const formatRef = (number: number) => `BD-${number}`;

/** A short list for the dashboard, with how many there are in total. */
const queueSchema = z.object({ items: z.array(requestSummarySchema), total: z.number().int() });

export const activityItemSchema = z
  .object({
    id: z.uuid(),
    type: requestEventSchema.shape.type,
    createdAt: z.iso.datetime(),
    actor: z.object({ name: z.string(), role: z.enum(ROLES) }).nullable(),
    request: z.object({ id: z.uuid(), ref: z.string(), title: z.string() }),
    internal: z.boolean(),
    /** The status moved to, or the technician assigned. */
    to: z.string().nullable(),
    /** The first 160 characters of a comment. */
    excerpt: z.string().nullable(),
  })
  .meta({ id: 'ActivityItem' });
export type ActivityItem = z.infer<typeof activityItemSchema>;

export const dashboardSchema = z
  .object({
    /** How many distinct requests are in the urgent, unassigned and stale queues together. */
    needsAttention: z.number().int(),
    queues: z.object({
      /** Active and high or emergency urgency, most urgent and oldest first. */
      urgent: queueSchema,
      /** Open with nobody assigned, oldest first. */
      unassigned: queueSchema,
      /** Assigned, in progress or on hold with no change for two days. */
      stale: queueSchema,
      /** Fixed, waiting for the tenant to confirm. */
      resolved: queueSchema,
    }),
    /** The last 14 days in the caller's time zone, oldest first. */
    trend: z.array(
      z.object({ date: z.iso.date(), created: z.number().int(), resolved: z.number().int() }),
    ),
    activeByCategory: z.record(z.enum(CATEGORIES), z.number().int()),
    activity: z.array(activityItemSchema),
  })
  .meta({ id: 'Dashboard' });
export type Dashboard = z.infer<typeof dashboardSchema>;

/**
 * How often a client re-reads a request while one of its photos is still processing. Live
 * updates normally announce the finished photo first; this covers a dropped stream.
 */
export const PHOTO_RECHECK_MS = 3000;

export const photoRecheckInterval = (detail: RequestDetail | undefined) =>
  detail?.attachments.some((a) => a.status === 'processing') ? PHOTO_RECHECK_MS : false;

/**
 * The technician on a request, for whoever may see that request. Work facts only: a
 * technician's phone and email are never shared, and messages go through the request.
 */
export const technicianCardSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    buildingName: z.string(),
    /** When they were given this request. */
    assignedAt: z.iso.datetime().nullable(),
    /** When they started work on it; null until then. */
    startedAt: z.iso.datetime().nullable(),
    /**
     * Repairs they have finished, in every building they work in. Never counted per building:
     * in a small building that would hint at what the neighbours reported.
     */
    jobsFinished: z.number().int(),
    /** Median hours from assignment to fixed over the last 180 days; null with too few jobs. */
    typicalFixHours: z.number().nullable(),
    /** The kinds of repair they finish most often, most first: at most three, each done 3+ times. */
    strengths: z.array(z.enum(CATEGORIES)).max(3),
  })
  .meta({ id: 'TechnicianCard' });
export type TechnicianCard = z.infer<typeof technicianCardSchema>;

export const technicianOnRequestSchema = z
  .object({ technician: technicianCardSchema.nullable() })
  .meta({ id: 'TechnicianOnRequest' });
