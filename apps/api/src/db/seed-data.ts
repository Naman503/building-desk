import type { Category, RequestStatus, Urgency } from '@building-desk/shared';
import { sql } from 'drizzle-orm';
import { hashPassword, sha256 } from '../lib/crypto';
import type { Db } from './client';
import {
  buildings,
  invites,
  maintenanceRequests,
  requestEvents,
  staffBuildings,
  tenancies,
  units,
  userPreferences,
  users,
} from './schema';

/** Shared by every demo account. Documented in the README; never used outside local demos. */
export const DEMO_PASSWORD = 'BuildingDesk!2026';
/** A ready-to-use invite for unit 1A in Maple Court, for trying the invite flow. */
export const DEMO_INVITE = { code: 'MAPLE1A2', email: 'new.tenant@example.com' } as const;

export const DEMO_USERS = {
  maya: { email: 'maya.manager@example.com', name: 'Maya Fernandes', role: 'manager' },
  omar: { email: 'omar.manager@example.com', name: 'Omar Haddad', role: 'manager' },
  tom: { email: 'tom.tech@example.com', name: 'Tom Okafor', role: 'technician' },
  priya: { email: 'priya.tech@example.com', name: 'Priya Nair', role: 'technician' },
  leo: { email: 'leo.tech@example.com', name: 'Leo Martins', role: 'technician' },
  ana: { email: 'ana.tenant@example.com', name: 'Ana Silva', role: 'tenant' },
  ben: { email: 'ben.tenant@example.com', name: 'Ben Carter', role: 'tenant' },
  carla: { email: 'carla.tenant@example.com', name: 'Carla Diaz', role: 'tenant' },
  asha: { email: 'admin@example.com', name: 'Asha Rao', role: 'admin' },
} as const;
export type DemoUserKey = keyof typeof DEMO_USERS;

const TABLES = [
  'audit_log',
  'user_preferences',
  'duplicate_hints',
  'ai_calls',
  'ai_settings',
  'ai_provider_keys',
  'request_events',
  'attachments',
  'maintenance_requests',
  'invites',
  'refresh_tokens',
  'tenancies',
  'staff_buildings',
  'users',
  'units',
  'buildings',
  'rate_limits',
];

export async function resetDatabase(db: Db) {
  await db.execute(sql.raw(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`));
  await db.execute(sql`ALTER SEQUENCE maintenance_requests_number_seq RESTART WITH 1001`);
}

export async function isSeeded(db: Db) {
  const rows = await db.select({ id: users.id }).from(users).limit(1);
  return rows.length > 0;
}

/**
 * Two buildings with their own manager and technicians, three tenants and a handful of
 * requests in different states, so every screen has something to show.
 */
export async function seedDemoData(db: Db, opts: { passwordHash?: string } = {}) {
  const passwordHash = opts.passwordHash ?? (await hashPassword(DEMO_PASSWORD));

  return db.transaction(async (tx) => {
    const [maple, harbour] = await tx
      .insert(buildings)
      .values([
        { name: 'Maple Court', address: '12 Maple Street' },
        { name: 'Harbour View', address: '5 Quay Road' },
      ])
      .returning();
    if (!maple || !harbour) throw new Error('Seeding buildings failed');

    const unitRows = await tx
      .insert(units)
      .values([
        ...['1A', '1B', '2A', '2B', '3A', '3B'].map((label) => ({ buildingId: maple.id, label })),
        ...['101', '102', '201', '202'].map((label) => ({ buildingId: harbour.id, label })),
      ])
      .returning();
    const unit = (buildingId: string, label: string) => {
      const u = unitRows.find((r) => r.buildingId === buildingId && r.label === label);
      if (!u) throw new Error(`Unknown unit ${label}`);
      return u;
    };

    const phones: Partial<Record<DemoUserKey, string>> = {
      ana: '+44 7700 900101',
      ben: '+44 7700 900102',
      carla: '+44 7700 900103',
    };
    const userRows = await tx
      .insert(users)
      .values(
        Object.entries(DEMO_USERS).map(([key, u]) => ({
          ...u,
          passwordHash,
          phone: phones[key as DemoUserKey] ?? null,
        })),
      )
      .returning();
    const id = (key: DemoUserKey) => {
      const u = userRows.find((r) => r.email === DEMO_USERS[key].email);
      if (!u) throw new Error(`Unknown user ${key}`);
      return u.id;
    };

    await tx.insert(staffBuildings).values([
      { userId: id('maya'), buildingId: maple.id },
      { userId: id('tom'), buildingId: maple.id },
      { userId: id('priya'), buildingId: maple.id },
      { userId: id('omar'), buildingId: harbour.id },
      { userId: id('leo'), buildingId: harbour.id },
    ]);

    // The demo admin's console opens on Maple Court; they can change it in Settings.
    await tx.insert(userPreferences).values({ userId: id('asha'), defaultBuildingId: maple.id });

    await tx.insert(tenancies).values([
      { userId: id('ana'), unitId: unit(maple.id, '2A').id },
      { userId: id('ben'), unitId: unit(maple.id, '3B').id },
      { userId: id('carla'), unitId: unit(harbour.id, '101').id },
    ]);

    await tx.insert(invites).values({
      unitId: unit(maple.id, '1A').id,
      email: DEMO_INVITE.email,
      name: 'Noah Bennett',
      codeHash: sha256(DEMO_INVITE.code),
      expiresAt: new Date(Date.now() + 365 * 86_400_000),
      createdById: id('maya'),
    });

    type Seed = {
      tenant: DemoUserKey;
      title: string;
      description: string;
      location?: string;
      category: Category;
      urgency: Urgency;
      status: RequestStatus;
      assignee?: DemoUserKey;
      daysAgo: number;
    };
    const seeds: Seed[] = [
      {
        tenant: 'ana',
        title: 'Kitchen tap keeps dripping',
        description: 'The cold tap in the kitchen drips constantly, even when fully closed.',
        location: 'Kitchen',
        category: 'plumbing',
        urgency: 'medium',
        status: 'in_progress',
        assignee: 'tom',
        daysAgo: 3,
      },
      {
        tenant: 'ana',
        title: 'Hallway light flickers',
        description: 'The ceiling light in the hallway flickers and buzzes in the evenings.',
        location: 'Hallway',
        category: 'electrical',
        urgency: 'low',
        status: 'resolved',
        assignee: 'priya',
        daysAgo: 9,
      },
      {
        tenant: 'ben',
        title: 'No heating in bedroom',
        description: 'The bedroom radiator stays cold. The other radiators are working fine.',
        location: 'Bedroom',
        category: 'hvac',
        urgency: 'high',
        status: 'open',
        daysAgo: 1,
      },
      {
        tenant: 'ben',
        title: 'Front door lock is stiff',
        description: 'The key is hard to turn in the front door lock, especially in the morning.',
        category: 'security',
        urgency: 'medium',
        status: 'assigned',
        assignee: 'tom',
        daysAgo: 2,
      },
      {
        tenant: 'carla',
        title: 'Washing machine leaks',
        description: 'Water pools under the washing machine after every wash cycle.',
        location: 'Utility room',
        category: 'appliance',
        urgency: 'high',
        status: 'open',
        daysAgo: 0,
      },
    ];

    for (const s of seeds) {
      const createdAt = new Date(Date.now() - s.daysAgo * 86_400_000);
      const tenantUnit = s.tenant === 'carla' ? unit(harbour.id, '101') : undefined;
      const unitRow = tenantUnit ?? unit(maple.id, s.tenant === 'ana' ? '2A' : '3B');
      const [req] = await tx
        .insert(maintenanceRequests)
        .values({
          buildingId: unitRow.buildingId,
          unitId: unitRow.id,
          tenantId: id(s.tenant),
          assigneeId: s.assignee ? id(s.assignee) : null,
          title: s.title,
          description: s.description,
          location: s.location ?? null,
          category: s.category,
          urgency: s.urgency,
          status: s.status,
          idempotencyKey: crypto.randomUUID(),
          requestHash: 'seed',
          createdAt,
          updatedAt: createdAt,
          resolvedAt:
            s.status === 'resolved' ? new Date(createdAt.getTime() + 2 * 86_400_000) : null,
        })
        .returning();
      if (!req) throw new Error('Seeding request failed');

      const manager = unitRow.buildingId === maple.id ? id('maya') : id('omar');
      const at = (hours: number) => new Date(createdAt.getTime() + hours * 3_600_000);
      const events: (typeof requestEvents.$inferInsert)[] = [
        { requestId: req.id, actorId: id(s.tenant), type: 'created', createdAt: at(0) },
      ];
      if (s.assignee) {
        events.push({
          requestId: req.id,
          actorId: manager,
          type: 'assigned',
          data: { assigneeId: id(s.assignee), assigneeName: DEMO_USERS[s.assignee].name },
          createdAt: at(2),
        });
        events.push({
          requestId: req.id,
          actorId: manager,
          type: 'status_changed',
          data: { from: 'open', to: 'assigned' },
          createdAt: at(2),
        });
      }
      if (s.status === 'in_progress' || s.status === 'resolved') {
        events.push({
          requestId: req.id,
          actorId: s.assignee ? id(s.assignee) : manager,
          type: 'status_changed',
          data: { from: 'assigned', to: 'in_progress' },
          createdAt: at(20),
        });
        events.push({
          requestId: req.id,
          actorId: s.assignee ? id(s.assignee) : manager,
          type: 'comment',
          data: { body: 'On it. I will bring a replacement part tomorrow morning.' },
          createdAt: at(21),
        });
      }
      if (s.status === 'resolved') {
        events.push({
          requestId: req.id,
          actorId: s.assignee ? id(s.assignee) : manager,
          type: 'status_changed',
          data: {
            from: 'in_progress',
            to: 'resolved',
            note: 'Replaced the starter in the fitting.',
          },
          createdAt: at(48),
        });
      }
      await tx.insert(requestEvents).values(events);
    }

    return { buildings: { maple, harbour }, userId: id };
  });
}
