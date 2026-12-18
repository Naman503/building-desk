import {
  assignBodySchema,
  commentBodySchema,
  createRequestBodySchema,
  dashboardQuerySchema,
  dashboardSchema,
  listRequestsQuerySchema,
  requestDetailSchema,
  requestListSchema,
  staffMemberSchema,
  statsSchema,
  technicianOnRequestSchema,
  transitionBodySchema,
  updateRequestBodySchema,
} from '@building-desk/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { getDashboard } from '../domain/dashboard';
import {
  addComment,
  assignRequest,
  createRequest,
  getRequestDetail,
  getStats,
  listRequests,
  listTechnicians,
  transitionRequest,
  updateRequest,
} from '../domain/requests';
import { technicianOnRequest } from '../domain/technician';
import { problemResponses } from '../lib/problem';
import { RateLimiter, rateLimit } from '../lib/rate-limit';
import type { AppEnv } from '../types';

const idParam = z.object({ id: z.uuid() });
const detailResponse = {
  description: 'The request with its timeline',
  content: { 'application/json': { schema: requestDetailSchema } },
};
const secured = { security: [{ bearerAuth: [] }], middleware: [requireAuth] };

const listRoute = createRoute({
  method: 'get',
  path: '/requests',
  tags: ['Requests'],
  summary: 'List requests visible to the caller',
  description:
    'Tenants see their own requests, technicians the ones assigned to them, managers every request in their buildings.',
  ...secured,
  request: { query: listRequestsQuerySchema },
  responses: {
    200: {
      description: 'A page of requests',
      content: { 'application/json': { schema: requestListSchema } },
    },
    ...problemResponses(400, 401),
  },
});

const createRequestRoute = createRoute({
  method: 'post',
  path: '/requests',
  tags: ['Requests'],
  summary: 'Raise a maintenance request (tenants)',
  description:
    'Send a client-generated UUID in `Idempotency-Key`. Retrying with the same key and body returns the ' +
    'original request with 200 and `Idempotent-Replayed: true`; the same key with a different body is a 422.',
  ...secured,
  middleware: [requireAuth, requireRole('tenant')],
  request: {
    headers: z.object({
      'idempotency-key': z.uuid().describe('Client-generated UUID, one per draft'),
    }),
    body: { required: true, content: { 'application/json': { schema: createRequestBodySchema } } },
  },
  responses: {
    201: { ...detailResponse, description: 'Created' },
    200: { ...detailResponse, description: 'Replay of an earlier create with the same key' },
    ...problemResponses(400, 401, 403, 422, 429),
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/requests/{id}',
  tags: ['Requests'],
  summary: 'Get one request with its timeline',
  ...secured,
  request: { params: idParam },
  responses: { 200: detailResponse, ...problemResponses(400, 401, 404) },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/requests/{id}',
  tags: ['Requests'],
  summary: 'Edit a request',
  description:
    'Tenants may edit their request while it is open. Managers may change category and urgency while it is active.',
  ...secured,
  middleware: [requireAuth, requireRole('tenant', 'manager')],
  request: {
    params: idParam,
    body: { required: true, content: { 'application/json': { schema: updateRequestBodySchema } } },
  },
  responses: { 200: detailResponse, ...problemResponses(400, 401, 403, 404, 409) },
});

const transitionRoute = createRoute({
  method: 'post',
  path: '/requests/{id}/transitions',
  tags: ['Requests'],
  summary: 'Move a request to another status',
  description:
    "Allowed moves depend on the current status and the caller's role (see `allowedTransitions`).",
  ...secured,
  request: {
    params: idParam,
    body: { required: true, content: { 'application/json': { schema: transitionBodySchema } } },
  },
  responses: { 200: detailResponse, ...problemResponses(400, 401, 404, 409) },
});

const assignRoute = createRoute({
  method: 'post',
  path: '/requests/{id}/assign',
  tags: ['Requests'],
  summary: 'Assign a technician (managers)',
  ...secured,
  middleware: [requireAuth, requireRole('manager')],
  request: {
    params: idParam,
    body: { required: true, content: { 'application/json': { schema: assignBodySchema } } },
  },
  responses: { 200: detailResponse, ...problemResponses(400, 401, 403, 404, 409) },
});

const commentRoute = createRoute({
  method: 'post',
  path: '/requests/{id}/comments',
  tags: ['Requests'],
  summary: 'Add a comment, or a staff-only note',
  ...secured,
  request: {
    params: idParam,
    body: { required: true, content: { 'application/json': { schema: commentBodySchema } } },
  },
  responses: { 201: detailResponse, ...problemResponses(400, 401, 404, 409, 429) },
});

const staffRoute = createRoute({
  method: 'get',
  path: '/staff',
  tags: ['Staff'],
  summary: "Technicians in the manager's buildings, with their current workload",
  ...secured,
  middleware: [requireAuth, requireRole('manager')],
  responses: {
    200: {
      description: 'Technicians',
      content: { 'application/json': { schema: z.array(staffMemberSchema) } },
    },
    ...problemResponses(401, 403),
  },
});

const statsRoute = createRoute({
  method: 'get',
  path: '/stats',
  tags: ['Staff'],
  summary: 'Counts for the dashboard, scoped to the caller',
  ...secured,
  middleware: [requireAuth, requireRole('manager', 'technician', 'admin')],
  responses: {
    200: { description: 'Stats', content: { 'application/json': { schema: statsSchema } } },
    ...problemResponses(401, 403),
  },
});

const dashboardRoute = createRoute({
  method: 'get',
  path: '/dashboard',
  tags: ['Staff'],
  summary: 'What needs attention, recent trend and activity, scoped to the caller',
  ...secured,
  middleware: [requireAuth, requireRole('manager', 'technician', 'admin')],
  request: { query: dashboardQuerySchema },
  responses: {
    200: { description: 'Dashboard', content: { 'application/json': { schema: dashboardSchema } } },
    ...problemResponses(400, 401, 403),
  },
});

const technicianRoute = createRoute({
  method: 'get',
  path: '/requests/{id}/technician',
  tags: ['Requests'],
  summary: 'The technician on a request',
  description:
    'For anyone who may see the request. Work facts only (when they were assigned, jobs finished in this building, typical time to fix); never phone or email.',
  ...secured,
  request: { params: idParam },
  responses: {
    200: {
      description: 'The technician, or null while nobody is assigned',
      content: { 'application/json': { schema: technicianOnRequestSchema } },
    },
    ...problemResponses(400, 401, 404),
  },
});

export function requestRoutes() {
  const app = new OpenAPIHono<AppEnv>();
  // Generous for people, tight enough to stop a runaway client or a spammer.
  const writes = new RateLimiter('writes', 30, 60_000);
  const limitWrites = rateLimit(writes, (c) => `user:${c.get('user')?.id ?? 'anon'}`);

  app.openapi(listRoute, async (c) => {
    const result = await listRequests(c.get('deps').db, c.get('user'), c.req.valid('query'));
    return c.json(result, 200);
  });

  app.openapi(createRequestRoute, async (c) => {
    await limitWrites(c, async () => {});
    const { db } = c.get('deps');
    const user = c.get('user');
    const result = await createRequest(
      db,
      user,
      c.req.valid('json'),
      c.req.valid('header')['idempotency-key'],
    );
    const detail = await getRequestDetail(db, user, result.id);
    if (result.replayed) {
      c.header('Idempotent-Replayed', 'true');
      return c.json(detail, 200);
    }
    c.header('Location', `/v1/requests/${result.id}`);
    return c.json(detail, 201);
  });

  app.openapi(getRoute, async (c) => {
    const detail = await getRequestDetail(c.get('deps').db, c.get('user'), c.req.valid('param').id);
    return c.json(detail, 200);
  });

  app.openapi(technicianRoute, async (c) => {
    const technician = await technicianOnRequest(
      c.get('deps').db,
      c.get('user'),
      c.req.valid('param').id,
    );
    return c.json({ technician }, 200);
  });

  app.openapi(updateRoute, async (c) => {
    const { db } = c.get('deps');
    const { id } = c.req.valid('param');
    await updateRequest(db, c.get('user'), id, c.req.valid('json'));
    return c.json(await getRequestDetail(db, c.get('user'), id), 200);
  });

  app.openapi(transitionRoute, async (c) => {
    const { db } = c.get('deps');
    const { id } = c.req.valid('param');
    const { to, note } = c.req.valid('json');
    await transitionRequest(db, c.get('user'), id, to, note);
    return c.json(await getRequestDetail(db, c.get('user'), id), 200);
  });

  app.openapi(assignRoute, async (c) => {
    const { db } = c.get('deps');
    const { id } = c.req.valid('param');
    const { assigneeId, note } = c.req.valid('json');
    await assignRequest(db, c.get('user'), id, assigneeId, note);
    return c.json(await getRequestDetail(db, c.get('user'), id), 200);
  });

  app.openapi(commentRoute, async (c) => {
    await limitWrites(c, async () => {});
    const { db } = c.get('deps');
    const { id } = c.req.valid('param');
    const { body, internal } = c.req.valid('json');
    await addComment(db, c.get('user'), id, body, internal);
    return c.json(await getRequestDetail(db, c.get('user'), id), 201);
  });

  app.openapi(staffRoute, async (c) =>
    c.json(await listTechnicians(c.get('deps').db, c.get('user')), 200),
  );
  app.openapi(dashboardRoute, async (c) =>
    c.json(await getDashboard(c.get('deps').db, c.get('user'), c.req.valid('query').tz), 200),
  );
  app.openapi(statsRoute, async (c) =>
    c.json(await getStats(c.get('deps').db, c.get('user')), 200),
  );

  return app;
}
