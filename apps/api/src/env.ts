import { z } from 'zod';

const boolFromString = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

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
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.infer<typeof envSchema> & {
  COOKIE_SECURE: boolean;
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
  return {
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    TRUST_PROXY: env.TRUST_PROXY ?? false,
    DEMO_MODE: env.DEMO_MODE ?? false,
  };
}
