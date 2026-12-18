import {
  accountAccessBodySchema,
  activityPageSchema,
  activityQuerySchema,
  adminInviteBodySchema,
  adminInviteSchema,
  adminOverviewQuerySchema,
  adminOverviewSchema,
  adminPreferencesSchema,
  createdAdminInviteSchema,
  peoplePageSchema,
  peopleQuerySchema,
  personSchema,
  staffBuildingsBodySchema,
  unitSchema,
} from '@building-desk/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { getOverview, listActivity, listBuildings, listPeople, setAccess } from '../domain/console';
import {
  allUnits,
  createAdminInvite,
  getPreferences,
  listAdminInvites,
  revokeAdminInvite,
  savePreferences,
  setStaffBuildings,
} from '../domain/people';
import { problemResponses } from '../lib/problem';
import { RateLimiter, rateLimit } from '../lib/rate-limit';
import type { AppEnv } from '../types';

const adminOnly = {
  tags: ['Admin console'],
  security: [{ bearerAuth: [] }],
  middleware: [requireAuth, requireRole('admin')],
};
const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

/** The admin console: the whole organisation, read-only on requests. */
export function consoleRoutes() {
  const app = new OpenAPIHono<AppEnv>();
  const limitAccess = rateLimit(
    new RateLimiter('admin-access', 60, 10 * 60_000),
    (c) => `user:${c.get('user').id}`,
  );
  const limitInvites = rateLimit(
    new RateLimiter('admin-invites', 60, 60 * 60_000),
    (c) => `user:${c.get('user').id}`,
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/overview',
      summary: 'People, requests, response times and trends across the organisation',
      ...adminOnly,
      request: { query: adminOverviewQuerySchema },
      responses: {
        200: json(adminOverviewSchema, 'Overview'),
        ...problemResponses(400, 401, 403),
      },
    }),
    async (c) => {
      const { buildingId, tz } = c.req.valid('query');
      return c.json(await getOverview(c.get('deps').db, buildingId, tz), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/buildings',
      summary: 'Every building, for filters',
      ...adminOnly,
      responses: {
        200: json(z.array(z.object({ id: z.uuid(), name: z.string() })), 'Buildings'),
        ...problemResponses(401, 403),
      },
    }),
    async (c) => c.json(await listBuildings(c.get('deps').db), 200),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/people',
      summary: 'Everyone with an account, with role, buildings and last sign-in',
      ...adminOnly,
      request: { query: peopleQuerySchema },
      responses: {
        200: json(peoplePageSchema, 'People'),
        ...problemResponses(400, 401, 403),
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json(await listPeople(c.get('deps').db, c.get('user'), c.req.valid('query')), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/people/{id}/access',
      summary: 'Suspend or restore an account',
      description:
        'Suspending signs the person out everywhere at once. Admins cannot suspend themselves or other admins.',
      ...adminOnly,
      middleware: [...adminOnly.middleware, limitAccess] as const,
      request: {
        params: z.object({ id: z.uuid() }),
        body: {
          required: true,
          content: { 'application/json': { schema: accountAccessBodySchema } },
        },
      },
      responses: {
        200: json(personSchema, 'The account after the change'),
        ...problemResponses(400, 401, 403, 404, 429),
      },
    }),
    async (c) =>
      c.json(
        await setAccess(
          c.get('deps').db,
          c.get('user'),
          c.req.valid('param').id,
          c.req.valid('json').status,
        ),
        200,
      ),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/activity',
      summary: 'Request, account and settings changes, newest first',
      ...adminOnly,
      request: { query: activityQuerySchema },
      responses: {
        200: json(activityPageSchema, 'Activity'),
        ...problemResponses(400, 401, 403),
      },
    }),
    async (c) => c.json(await listActivity(c.get('deps').db, c.req.valid('query')), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/people/{id}/buildings',
      summary: 'Set the buildings a technician or manager works in',
      ...adminOnly,
      middleware: [...adminOnly.middleware, limitAccess] as const,
      request: {
        params: z.object({ id: z.uuid() }),
        body: {
          required: true,
          content: { 'application/json': { schema: staffBuildingsBodySchema } },
        },
      },
      responses: {
        200: json(personSchema, 'The person after the change'),
        ...problemResponses(400, 401, 403, 404, 409, 429),
      },
    }),
    async (c) =>
      c.json(
        await setStaffBuildings(
          c.get('deps').db,
          c.get('user'),
          c.req.valid('param').id,
          c.req.valid('json').buildingIds,
        ),
        200,
      ),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/units',
      summary: 'Every unit, with its tenant or pending invite',
      ...adminOnly,
      responses: {
        200: json(z.array(unitSchema), 'Units'),
        ...problemResponses(401, 403),
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json(await allUnits(c.get('deps').db), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/invites',
      summary: 'Invites of every kind, newest first',
      ...adminOnly,
      responses: {
        200: json(z.array(adminInviteSchema), 'Invites'),
        ...problemResponses(401, 403),
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json(await listAdminInvites(c.get('deps').db), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/invites',
      summary: 'Invite a tenant, technician, manager or admin',
      description:
        'Returns a one-time code, shown once. Tenants use it in the app, everyone else at /join in the portal.',
      ...adminOnly,
      middleware: [...adminOnly.middleware, limitInvites] as const,
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: adminInviteBodySchema } },
        },
      },
      responses: {
        201: json(createdAdminInviteSchema, 'The invite, with its code'),
        ...problemResponses(400, 401, 403, 404, 409, 429),
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json(
        await createAdminInvite(c.get('deps').db, c.get('user'), c.req.valid('json')),
        201,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/invites/{id}',
      summary: 'Cancel an invite that has not been used',
      ...adminOnly,
      request: { params: z.object({ id: z.uuid() }) },
      responses: {
        204: { description: 'Cancelled' },
        ...problemResponses(401, 403, 404, 409),
      },
    }),
    async (c) => {
      await revokeAdminInvite(c.get('deps').db, c.get('user'), c.req.valid('param').id);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/preferences',
      summary: "The signed-in admin's console preferences",
      ...adminOnly,
      responses: {
        200: json(adminPreferencesSchema, 'Preferences'),
        ...problemResponses(401, 403),
      },
    }),
    async (c) => c.json(await getPreferences(c.get('deps').db, c.get('user')), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/preferences',
      summary: "Save the signed-in admin's console preferences",
      ...adminOnly,
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: adminPreferencesSchema } },
        },
      },
      responses: {
        200: json(adminPreferencesSchema, 'Saved preferences'),
        ...problemResponses(400, 401, 403),
      },
    }),
    async (c) =>
      c.json(await savePreferences(c.get('deps').db, c.get('user'), c.req.valid('json')), 200),
  );

  return app;
}
