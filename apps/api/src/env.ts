import { z } from 'zod';

const boolFromString = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

/** Optional secret or URL; an empty value (as docker compose passes an unset variable) is unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  /** HMAC key for access tokens. At least 32 random bytes in production. */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  /** Browser origins allowed to call the API with cookies (comma separated). */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:8080')
    .transform((s) =>
      s
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  /** Send the refresh cookie only over HTTPS. Off for plain-HTTP local development. */
  COOKIE_SECURE: boolFromString,
  /** Trust X-Forwarded-For for client IPs (only behind a proxy you control). */
  TRUST_PROXY: boolFromString,
  /** Local demo: seeds demo accounts and allows the example JWT secret. Never in real deployments. */
  DEMO_MODE: boolFromString,
  /**
   * S3-compatible photo storage. Leave S3_BUCKET unset in development to keep photos in memory;
   * production refuses to start without it.
   */
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().min(3).optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: boolFromString,
  /** Where photos are processed: in the API process, or "off" when separate workers run. */
  PHOTO_WORKER: z.enum(['inline', 'off']).default('inline'),
  /**
   * AI provider keys. Each is optional: the admin picks a provider in the portal, and only a
   * provider whose key (or local server URL) is set here can be switched on.
   */
  ANTHROPIC_API_KEY: optional(z.string()),
  OPENAI_API_KEY: optional(z.string()),
  GEMINI_API_KEY: optional(z.string()),
  /** An OpenAI-compatible local server, e.g. Ollama at http://localhost:11434/v1. */
  LOCAL_AI_BASE_URL: optional(z.url()),
  LOCAL_AI_API_KEY: optional(z.string()),
  /**
   * Encrypts provider keys that admins save in the portal. Without it, keys can only be set
   * here in the environment. Changing it makes saved keys unreadable (admins re-enter them).
   */
  AI_KEYS_SECRET: optional(z.string().min(32, 'AI_KEYS_SECRET must be at least 32 characters')),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.infer<typeof envSchema> & {
  COOKIE_SECURE: boolean;
  S3_FORCE_PATH_STYLE: boolean;
  TRUST_PROXY: boolean;
  DEMO_MODE: boolean;
};

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  if (
    env.NODE_ENV === 'production' &&
    !env.DEMO_MODE &&
    /change-me|replace-with/i.test(env.JWT_SECRET)
  ) {
    throw new Error('JWT_SECRET is still the example value. Set a random secret for production.');
  }
  if (
    env.NODE_ENV === 'production' &&
    !env.DEMO_MODE &&
    env.AI_KEYS_SECRET &&
    /change-me|replace-with/i.test(env.AI_KEYS_SECRET)
  ) {
    throw new Error('AI_KEYS_SECRET is still the example value. Set a random secret.');
  }
  if (env.S3_BUCKET && !(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY)) {
    throw new Error(
      'S3_BUCKET is set, so S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are needed too.',
    );
  }
  if (env.NODE_ENV === 'production' && !env.S3_BUCKET) {
    throw new Error('Set S3_BUCKET (and its credentials) so photos are stored durably.');
  }
  return {
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    TRUST_PROXY: env.TRUST_PROXY ?? false,
    DEMO_MODE: env.DEMO_MODE ?? false,
    S3_FORCE_PATH_STYLE: env.S3_FORCE_PATH_STYLE ?? false,
  };
}
