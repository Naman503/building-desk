import {
  createdInviteSchema,
  createInviteBodySchema,
  inviteSchema,
  unitSchema,
} from '@building-desk/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import {
  createInvite,
  deactivateTenant,
  listInvites,
  listUnits,
  revokeInvite,
} from '../domain/invites';
import { problemResponses } from '../lib/problem';
import type { AppEnv } from '../types';

const managerOnly = {
  tags: ['Tenants and invites'],
  security: [{ bearerAuth: [] }],
  middleware: [requireAuth, requireRole('manager')],
};
const idParam = z.object({ id: z.uuid() });

export function adminRoutes() {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/units',
      summary: "Units in the manager's buildings, with tenant and pending invite",
      ...managerOnly,
      responses: {
        200: {
          description: 'Units',
          content: { 'application/json': { schema: z.array(unitSchema) } },
        },
        ...problemResponses(401, 403),
      },
    }),
    async (c) => c.json(await listUnits(c.get('deps').db, c.get('user')), 200),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/invites',
      summary: "Invites sent for the manager's buildings",
      ...managerOnly,
      responses: {
        200: {
          description: 'Invites',
          content: { 'application/json': { schema: z.array(inviteSchema) } },
        },
        ...problemResponses(401, 403),
      },
    }),
    async (c) => c.json(await listInvites(c.get('deps').db, c.get('user')), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/invites',
      summary: 'Invite a tenant to a unit',
      description:
        'Returns a one-time code valid for 7 days. The code is shown only in this response.',
      ...managerOnly,
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: createInviteBodySchema } },
        },
      },
      responses: {
        201: {
          description: 'Invite created',
          content: { 'application/json': { schema: createdInviteSchema } },
        },
        ...problemResponses(400, 401, 403, 404, 409),
      },
    }),
    async (c) => {
      const invite = await createInvite(c.get('deps').db, c.get('user'), c.req.valid('json'));
      c.header('Cache-Control', 'no-store');
      return c.json(invite, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/invites/{id}',
      summary: 'Revoke an unused invite',
      ...managerOnly,
      request: { params: idParam },
      responses: { 204: { description: 'Revoked' }, ...problemResponses(401, 403, 404, 409) },
    }),
    async (c) => {
      await revokeInvite(c.get('deps').db, c.get('user'), c.req.valid('param').id);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/tenants/{id}/deactivate',
      summary: 'End a tenancy (move-out): disables the account and its sessions',
      ...managerOnly,
      request: { params: idParam },
      responses: { 204: { description: 'Deactivated' }, ...problemResponses(401, 403, 404) },
    }),
    async (c) => {
      await deactivateTenant(c.get('deps').db, c.get('user'), c.req.valid('param').id);
      return c.body(null, 204);
    },
  );

  return app;
}
