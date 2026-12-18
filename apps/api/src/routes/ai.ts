import {
  aiFeaturesSchema,
  aiKeyBodySchema,
  aiSettingsBodySchema,
  aiSettingsSchema,
  aiTestResultSchema,
  duplicateCheckSchema,
  KEYED_PROVIDERS,
  localAiSchema,
  pullBodySchema,
  replyDraftSchema,
  requestSummaryTextSchema,
  triageBodySchema,
  triageResultSchema,
} from '@building-desk/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import {
  aiFeatures,
  draftReply,
  duplicateHint,
  getAiSettings,
  removeAiKey,
  saveAiKey,
  saveAiSettings,
  startModelDownload,
  summarizeRequest,
  testProvider,
  triage,
} from '../domain/ai';
import { HttpError, problemResponses } from '../lib/problem';
import { RateLimiter, rateLimit } from '../lib/rate-limit';
import type { AppEnv } from '../types';

const security = [{ bearerAuth: [] }];
const idParam = z.object({ id: z.uuid() });
const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

export function aiRoutes() {
  const app = new OpenAPIHono<AppEnv>();
  const perUser = (name: string, limit: number, windowMs: number) =>
    rateLimit(new RateLimiter(name, limit, windowMs), (c) => `user:${c.get('user').id}`);
  // Triage runs as the tenant types (debounced); helpers and tests are clicked.
  const limitTriage = perUser('ai-triage', 30, 10 * 60_000);
  const limitHelpers = perUser('ai-helpers', 30, 10 * 60_000);
  // A failed check is not saved, so without a limit page loads could call the provider again and again.
  const limitDuplicates = perUser('ai-duplicates', 120, 10 * 60_000);
  const limitTests = perUser('ai-tests', 10, 10 * 60_000);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/ai/features',
      tags: ['AI'],
      summary: 'Which AI features are working now',
      security,
      middleware: [requireAuth],
      responses: { 200: json(aiFeaturesSchema, 'Features'), ...problemResponses(401) },
    }),
    async (c) => c.json(await aiFeatures(c.get('deps')), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/ai/triage',
      tags: ['AI'],
      summary: 'Suggest a title, category and urgency for a description (tenants)',
      description:
        'Uses the AI provider when triage is on, otherwise (or when it fails) a keyword list. Only the description is sent to the provider.',
      security,
      middleware: [requireAuth, requireRole('tenant'), limitTriage] as const,
      request: {
        body: { required: true, content: { 'application/json': { schema: triageBodySchema } } },
      },
      responses: {
        200: json(triageResultSchema, 'Suggestion'),
        ...problemResponses(400, 401, 403, 429),
      },
    }),
    async (c) => {
      const { description } = c.req.valid('json');
      return c.json({ suggestion: await triage(c.get('deps'), description) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/requests/{id}/duplicate-hint',
      tags: ['AI'],
      summary: 'An earlier report that looks like the same problem (managers)',
      security,
      middleware: [requireAuth, requireRole('manager'), limitDuplicates] as const,
      request: { params: idParam },
      responses: {
        200: json(duplicateCheckSchema, 'The likely duplicate, or null'),
        ...problemResponses(400, 401, 403, 404, 429),
      },
    }),
    async (c) => {
      const hint = await duplicateHint(c.get('deps'), c.get('user'), c.req.valid('param').id);
      return c.json({ hint }, 200);
    },
  );

  const helperRoute = (path: string, summary: string, schema: z.ZodType) =>
    createRoute({
      method: 'post',
      path,
      tags: ['AI'],
      summary,
      description:
        'People appear to the provider by role only: no names or contact details are sent.',
      security,
      middleware: [requireAuth, requireRole('manager', 'technician'), limitHelpers] as const,
      request: { params: idParam },
      responses: {
        200: json(schema, 'Generated text'),
        ...problemResponses(400, 401, 403, 404, 409, 429, 502),
      },
    });

  app.openapi(
    helperRoute(
      '/requests/{id}/ai/summary',
      'Summarize a request and its timeline (staff)',
      requestSummaryTextSchema,
    ),
    async (c) =>
      c.json(await summarizeRequest(c.get('deps'), c.get('user'), c.req.valid('param').id), 200),
  );

  app.openapi(
    helperRoute('/requests/{id}/ai/reply', 'Draft a reply to the tenant (staff)', replyDraftSchema),
    async (c) =>
      c.json(await draftReply(c.get('deps'), c.get('user'), c.req.valid('param').id), 200),
  );

  const adminOnly = { tags: ['AI settings'], security };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/ai',
      summary: 'AI provider, model, features and usage (admins)',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin')],
      responses: { 200: json(aiSettingsSchema, 'Settings'), ...problemResponses(401, 403) },
    }),
    async (c) => c.json(await getAiSettings(c.get('deps')), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/ai',
      summary: 'Change the AI provider, model and features (admins)',
      description:
        'API keys are set with PUT /admin/ai/keys/{provider} or in the environment. A provider without a key is refused with 409.',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin')],
      request: {
        body: { required: true, content: { 'application/json': { schema: aiSettingsBodySchema } } },
      },
      responses: {
        200: json(aiSettingsSchema, 'Saved settings'),
        ...problemResponses(400, 401, 403, 409),
      },
    }),
    async (c) =>
      c.json(await saveAiSettings(c.get('deps'), c.get('user'), c.req.valid('json')), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/ai/test',
      summary: 'Try a provider and model with a sample report, without saving (admins)',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin'), limitTests] as const,
      request: {
        body: { required: true, content: { 'application/json': { schema: aiSettingsBodySchema } } },
      },
      responses: {
        200: json(aiTestResultSchema, 'Result'),
        ...problemResponses(400, 401, 403, 429),
      },
    }),
    async (c) => c.json(await testProvider(c.get('deps'), c.req.valid('json')), 200),
  );

  const providerParam = z.object({ provider: z.enum(KEYED_PROVIDERS) });
  const limitKeys = perUser('ai-keys', 20, 10 * 60_000);
  const limitPulls = perUser('ai-pulls', 10, 60 * 60_000);

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/ai/keys/{provider}',
      summary: 'Save an API key for a provider, encrypted (admins)',
      description:
        'The key is encrypted with AES-256-GCM under AI_KEYS_SECRET before it is stored, and is never returned: responses show only its last four characters. A key set in the environment wins and cannot be replaced here (409).',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin'), limitKeys] as const,
      request: {
        params: providerParam,
        body: { required: true, content: { 'application/json': { schema: aiKeyBodySchema } } },
      },
      responses: {
        200: json(aiSettingsSchema, 'Settings with the new key hint'),
        ...problemResponses(400, 401, 403, 409, 429),
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json(
        await saveAiKey(
          c.get('deps'),
          c.get('user'),
          c.req.valid('param').provider,
          c.req.valid('json').apiKey,
        ),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/ai/keys/{provider}',
      summary: 'Remove a saved API key (admins)',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin'), limitKeys] as const,
      request: { params: providerParam },
      responses: {
        200: json(aiSettingsSchema, 'Settings without the key'),
        ...problemResponses(401, 403, 404, 409, 429),
      },
    }),
    async (c) =>
      c.json(await removeAiKey(c.get('deps'), c.get('user'), c.req.valid('param').provider), 200),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/ai/local',
      summary: 'Local model server (Ollama): status, downloaded models and suggestions (admins)',
      description:
        'The server is reached only at LOCAL_AI_BASE_URL from the environment. Memory needs are estimates from the download size.',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin')],
      responses: { 200: json(localAiSchema, 'Local models'), ...problemResponses(401, 403) },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json(await c.get('deps').ollama.overview(), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/ai/local/pull',
      summary: 'Download a model into the local server (admins)',
      description: 'One download at a time. Follow its progress with GET /admin/ai/local.',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin'), limitPulls] as const,
      request: {
        body: { required: true, content: { 'application/json': { schema: pullBodySchema } } },
      },
      responses: {
        202: json(localAiSchema, 'Download started'),
        ...problemResponses(400, 401, 403, 409, 429),
      },
    }),
    async (c) =>
      c.json(
        await startModelDownload(c.get('deps'), c.get('user'), c.req.valid('json').model),
        202,
      ),
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/ai/local/pull',
      summary: 'Stop the running model download (admins)',
      ...adminOnly,
      middleware: [requireAuth, requireRole('admin')],
      responses: { 204: { description: 'Stopped' }, ...problemResponses(401, 403, 404) },
    }),
    async (c) => {
      if (!c.get('deps').ollama.cancelPull()) {
        throw new HttpError(404, 'not_found', 'No download is running');
      }
      return c.body(null, 204);
    },
  );

  return app;
}
