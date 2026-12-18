import {
  AI_FEATURES,
  AI_PROVIDERS,
  AUDIT_ACTIONS,
  BEST_TIMES,
  CATEGORIES,
  PHOTO_STATUSES,
  REQUEST_STATUSES,
  ROLES,
  URGENCIES,
} from '@building-desk/shared';
import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Case-insensitive text, so "Ana@x.com" and "ana@x.com" are the same account. */
const citext = customType<{ data: string }>({ dataType: () => 'citext' });

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const roleEnum = pgEnum('role', ROLES);
export const userStatusEnum = pgEnum('user_status', ['active', 'disabled']);
export const requestStatusEnum = pgEnum('request_status', REQUEST_STATUSES);
export const categoryEnum = pgEnum('category', CATEGORIES);
export const urgencyEnum = pgEnum('urgency', URGENCIES);
export const bestTimeEnum = pgEnum('best_time', BEST_TIMES);
export const photoStatusEnum = pgEnum('photo_status', PHOTO_STATUSES);
export const aiProviderEnum = pgEnum('ai_provider', AI_PROVIDERS);
export const aiFeatureEnum = pgEnum('ai_feature', AI_FEATURES);
export const eventTypeEnum = pgEnum('request_event_type', [
  'created',
  'updated',
  'assigned',
  'status_changed',
  'comment',
  'attachment_added',
  'marked_duplicate',
]);
export const eventVisibilityEnum = pgEnum('event_visibility', ['all', 'staff']);

// Buildings and people -------------------------------------------------------

export const buildings = pgTable('buildings', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  address: text('address').notNull(),
  createdAt: createdAt(),
});

export const units = pgTable(
  'units',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    buildingId: uuid('building_id')
      .notNull()
      .references(() => buildings.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('units_building_label_uq').on(t.buildingId, t.label)],
);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: citext('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  role: roleEnum('role').notNull(),
  status: userStatusEnum('status').notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A tenant's home. Only one active tenancy per tenant. */
export const tenancies = pgTable(
  'tenancies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'restrict' }),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tenancies_one_active_per_user_uq').on(t.userId).where(sql`${t.active}`),
    uniqueIndex('tenancies_one_active_per_unit_uq').on(t.unitId).where(sql`${t.active}`),
  ],
);

/** Which buildings a technician or manager works in. */
export const staffBuildings = pgTable(
  'staff_buildings',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    buildingId: uuid('building_id')
      .notNull()
      .references(() => buildings.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.buildingId] })],
);

export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The account the invite creates. Tenants join a unit; staff join buildings. */
    role: roleEnum('role').notNull().default('tenant'),
    /** Set for a tenant invite only. */
    unitId: uuid('unit_id').references(() => units.id, { onDelete: 'cascade' }),
    /** Buildings a technician or manager will work in. Checked again when the code is used. */
    buildingIds: uuid('building_ids').array().notNull().default(sql`'{}'::uuid[]`),
    email: citext('email').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    /** SHA-256 of the one-time code. The code itself is shown once to the manager. */
    codeHash: text('code_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdById: uuid('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('invites_email_idx').on(t.email),
    // At most one live invite per unit and per email.
    uniqueIndex('invites_one_pending_per_unit_uq')
      .on(t.unitId)
      .where(sql`${t.usedAt} is null and ${t.revokedAt} is null`),
    uniqueIndex('invites_one_pending_per_email_uq')
      .on(t.email)
      .where(sql`${t.usedAt} is null and ${t.revokedAt} is null`),
    check('invites_unit_for_tenants', sql`(${t.role} = 'tenant') = (${t.unitId} is not null)`),
  ],
);

// Sessions -------------------------------------------------------------------

/**
 * Refresh tokens are opaque: "<id>.<secret>". Only a SHA-256 of the secret is stored.
 * Every refresh rotates the token; presenting an already-rotated token revokes the whole family.
 */
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    client: text('client', { enum: ['web', 'mobile'] }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('refresh_tokens_family_idx').on(t.familyId),
    index('refresh_tokens_user_idx').on(t.userId),
  ],
);

// Maintenance requests -------------------------------------------------------

/** Fixed-window rate-limit counts, shared by every API instance. */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});

export const maintenanceRequests = pgTable(
  'maintenance_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Human-friendly number, shown as "BD-1042". */
    number: bigserial('number', { mode: 'number' }).notNull().unique(),
    buildingId: uuid('building_id')
      .notNull()
      .references(() => buildings.id),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => units.id),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => users.id),
    assigneeId: uuid('assignee_id').references(() => users.id),
    title: text('title').notNull(),
    description: text('description').notNull(),
    location: text('location'),
    category: categoryEnum('category').notNull(),
    urgency: urgencyEnum('urgency').notNull(),
    status: requestStatusEnum('status').notNull().default('open'),
    /** The tenant lets the technician in with the building key when they are out. */
    /** Null for requests reported before the app asked. */
    entryAllowed: boolean('entry_allowed'),
    bestTime: bestTimeEnum('best_time'),
    duplicateOfId: uuid('duplicate_of_id'),
    /** Client-generated key so a retried create never makes a second request. */
    idempotencyKey: uuid('idempotency_key').notNull(),
    /** SHA-256 of the create body, to detect a key reused for a different request. */
    requestHash: text('request_hash').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('requests_tenant_idempotency_uq').on(t.tenantId, t.idempotencyKey),
    index('requests_building_status_idx').on(t.buildingId, t.status, t.createdAt),
    index('requests_tenant_created_idx').on(t.tenantId, t.createdAt),
    index('requests_assignee_status_idx').on(t.assigneeId, t.status),
  ],
);

/** Audit log and timeline in one: every change to a request is an event. */
export const requestEvents = pgTable(
  'request_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => maintenanceRequests.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => users.id),
    type: eventTypeEnum('type').notNull(),
    visibility: eventVisibilityEnum('visibility').notNull().default('all'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    // clock_timestamp(), not now(): events written in one transaction must keep their order.
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [
    index('request_events_request_idx').on(t.requestId, t.createdAt),
    // The admin activity log pages through every event, newest first.
    index('request_events_created_idx').on(t.createdAt, t.id),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => maintenanceRequests.id, { onDelete: 'cascade' }),
    uploaderId: uuid('uploader_id')
      .notNull()
      .references(() => users.id),
    storageKey: text('storage_key').notNull().unique(),
    thumbnailKey: text('thumbnail_key').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** Client-generated, so a retried upload (e.g. from the offline outbox) is stored once. */
    idempotencyKey: uuid('idempotency_key'),
    /** The photo worker's queue: processing rows are its jobs, oldest first. */
    status: photoStatusEnum('status').notNull().default('ready'),
    /** Processing attempts so far; the worker gives up on a photo after a few. */
    attempts: integer('attempts').notNull().default(0),
    /**
     * When the worker may next pick the photo up: a lease while a worker has it (so a crashed
     * worker's job comes back), or a backoff after a failed attempt. Null means now.
     */
    retryAt: timestamp('retry_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('attachments_request_idx').on(t.requestId),
    index('attachments_processing_idx').on(t.createdAt).where(sql`${t.status} = 'processing'`),
    uniqueIndex('attachments_uploader_key_uq').on(t.uploaderId, t.idempotencyKey),
  ],
);

/**
 * The admin's AI choices: one row, id 1. API keys are not stored here: they come from
 * environment variables or, encrypted, from ai_provider_keys.
 */
export const aiSettings = pgTable(
  'ai_settings',
  {
    id: integer('id').primaryKey().default(1),
    /** Null: AI off, every feature uses its plain fallback. */
    provider: aiProviderEnum('provider'),
    model: text('model').notNull().default('claude-haiku-5-5'),
    triage: boolean('triage').notNull().default(true),
    duplicates: boolean('duplicates').notNull().default(true),
    helpers: boolean('helpers').notNull().default(true),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
  },
  (t) => [check('ai_settings_single_row', sql`${t.id} = 1`)],
);

/**
 * Provider API keys an admin saved in the portal, encrypted with AES-256-GCM under a key
 * derived from AI_KEYS_SECRET (an environment variable, never in the database). A database
 * leak alone exposes no usable key. Only the last four characters are kept in clear, to tell
 * keys apart.
 */
export const aiProviderKeys = pgTable('ai_provider_keys', {
  provider: aiProviderEnum('provider').primaryKey(),
  ciphertext: text('ciphertext').notNull(),
  last4: text('last4').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One row per provider call, for the admin's usage view. Holds no prompt or answer text. */
export const aiCalls = pgTable(
  'ai_calls',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    feature: aiFeatureEnum('feature').notNull(),
    provider: aiProviderEnum('provider').notNull(),
    model: text('model').notNull(),
    ok: boolean('ok').notNull(),
    ms: integer('ms').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('ai_calls_created_idx').on(t.createdAt)],
);

/** The duplicate check's answer for a request, worked out once and kept. */
export const duplicateHints = pgTable('duplicate_hints', {
  requestId: uuid('request_id')
    .primaryKey()
    .references(() => maintenanceRequests.id, { onDelete: 'cascade' }),
  /** Null: checked, nothing alike. */
  candidateId: uuid('candidate_id').references(() => maintenanceRequests.id, {
    onDelete: 'cascade',
  }),
  reason: text('reason'),
  source: text('source', { enum: ['ai', 'similarity'] }),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DbUser = typeof users.$inferSelect;
export type DbRequest = typeof maintenanceRequests.$inferSelect;

export const auditActionEnum = pgEnum('audit_action', AUDIT_ACTIONS);

/**
 * Who changed an account, an invite or a system setting, and when. Request changes have their
 * own timeline in request_events. Holds names of what changed, never passwords or codes.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: auditActionEnum('action').notNull(),
    subjectId: uuid('subject_id').references(() => users.id, { onDelete: 'set null' }),
    /** Short facts for the activity list, e.g. the unit an invite is for. */
    data: jsonb('data').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_created_idx').on(t.createdAt)],
);

/** Per-person choices that follow them to any browser. */
export const userPreferences = pgTable('user_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** The building the admin console opens on. Null means every building. */
  defaultBuildingId: uuid('default_building_id').references(() => buildings.id, {
    onDelete: 'set null',
  }),
  updatedAt: updatedAt(),
});
