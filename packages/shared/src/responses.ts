import { z } from 'zod';
import { CATEGORIES, REQUEST_STATUSES, ROLES, URGENCIES } from './enums';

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
    resolvedAt: z.iso.datetime().nullable(),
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
