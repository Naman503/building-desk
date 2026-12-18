import pino from 'pino';

/**
 * Structured logs. Secrets and personal data are redacted at the source,
 * so they never reach the log pipeline.
 */
export function createLogger(level: string, pretty = false) {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.refreshToken',
        '*.accessToken',
        '*.apiKey',
        '*.code',
        '*.email',
        '*.phone',
        '*.description',
      ],
      censor: '[redacted]',
    },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
  });
}

export type Logger = ReturnType<typeof createLogger>;
