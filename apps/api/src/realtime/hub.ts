import pg from 'pg';
import { z } from 'zod';
import type { Logger } from '../lib/logger';
import type { AuthUser } from '../types';

const CHANNEL = 'request_events';

/** What the database trigger announces for every new request event (see migration 0003). */
const changeSchema = z.object({
  eventId: z.uuid(),
  requestId: z.uuid(),
  type: z.string(),
  visibility: z.enum(['all', 'staff']),
  buildingId: z.uuid(),
  tenantId: z.uuid(),
  assigneeId: z.uuid().nullable(),
});
export type RequestChange = z.infer<typeof changeSchema>;

/**
 * `change`: something happened to one request.
 * `end`: the hub stopped or lost its database connection, so streams must close. Clients
 * reconnect (getting 503 until the hub is back) and refetch what they show, since changes in
 * the gap were not streamed.
 */
export type HubMessage = { kind: 'change'; change: RequestChange } | { kind: 'end' };

/**
 * The same rule as `visibleTo` in domain/requests.ts, applied to one event in memory.
 * Staff-only events never reach tenants.
 */
export function canSee(user: AuthUser, change: RequestChange): boolean {
  switch (user.role) {
    case 'tenant':
      return change.tenantId === user.id && change.visibility === 'all';
    case 'technician':
      return change.assigneeId === user.id && user.buildingIds.includes(change.buildingId);
    case 'manager':
      return user.buildingIds.includes(change.buildingId);
    case 'admin':
      return false;
  }
}

export type HubOptions = {
  /** How often an open stream sends a keep-alive and re-checks the session. */
  pingMs?: number;
  /** Longest a single stream stays open; clients reconnect with a fresh token. */
  maxStreamMs?: number;
  /** Open streams allowed per user, across tabs and devices, on this instance. */
  maxStreamsPerUser?: number;
  /** How often the listening connection is checked. */
  healthCheckMs?: number;
};

/**
 * Listens on one dedicated Postgres connection and fans changes out to the open streams of
 * this API instance. Several instances each listen, so updates reach every client wherever
 * it is connected.
 */
export class RealtimeHub {
  readonly pingMs: number;
  readonly maxStreamMs: number;
  readonly maxStreamsPerUser: number;
  readonly healthCheckMs: number;
  private readonly subscribers = new Set<(m: HubMessage) => void>();
  private readonly streamsByUser = new Map<string, number>();
  private client: pg.Client | null = null;
  private stopped = false;
  private retryMs = 1000;
  private connected = false;
  private healthTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly databaseUrl: string,
    private readonly logger: Logger,
    options: HubOptions = {},
  ) {
    this.pingMs = options.pingMs ?? 25_000;
    this.maxStreamMs = options.maxStreamMs ?? 15 * 60_000;
    this.maxStreamsPerUser = options.maxStreamsPerUser ?? 5;
    this.healthCheckMs = options.healthCheckMs ?? 30_000;
  }

  async start() {
    this.stopped = false;
    await this.connect();
  }

  /** Ends every open stream and closes the database connection. */
  async stop() {
    this.stopped = true;
    this.emit({ kind: 'end' });
    const client = this.client;
    this.client = null;
    this.connected = false;
    if (this.healthTimer) clearInterval(this.healthTimer);
    await client?.end().catch(() => {});
  }

  get isConnected() {
    return this.connected;
  }

  subscribe(fn: (m: HubMessage) => void) {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  /** Reserves a stream slot for a user; returns a release function, or null when at the limit. */
  openStream(userId: string): (() => void) | null {
    const open = this.streamsByUser.get(userId) ?? 0;
    if (open >= this.maxStreamsPerUser) return null;
    this.streamsByUser.set(userId, open + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.streamsByUser.get(userId) ?? 1) - 1;
      if (left <= 0) this.streamsByUser.delete(userId);
      else this.streamsByUser.set(userId, left);
    };
  }

  private emit(message: HubMessage) {
    for (const fn of this.subscribers) {
      try {
        fn(message);
      } catch (err) {
        this.logger.warn({ error: (err as Error).name }, 'Realtime subscriber failed');
      }
    }
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    // keepAlive lets the OS notice a connection that died without a reset (NAT, failover).
    const client = new pg.Client({ connectionString: this.databaseUrl, keepAlive: true });
    client.on('notification', (msg) => {
      if (msg.channel !== CHANNEL || !msg.payload) return;
      // A throw here would escape into pg's socket handler and crash the process.
      let payload: unknown;
      try {
        payload = JSON.parse(msg.payload);
      } catch {
        payload = null;
      }
      const parsed = changeSchema.safeParse(payload);
      if (parsed.success) this.emit({ kind: 'change', change: parsed.data });
      else this.logger.warn('Ignored a malformed request_events notification');
    });
    const onLost = () => {
      if (this.client !== client) return;
      this.client = null;
      this.connected = false;
      if (this.healthTimer) clearInterval(this.healthTimer);
      client.end().catch(() => {});
      // Streams cannot promise they saw every change any more: end them.
      this.emit({ kind: 'end' });
      this.scheduleReconnect();
    };
    client.on('error', (err) => {
      this.logger.warn({ error: err.name }, 'Realtime connection lost');
      onLost();
    });
    client.on('end', onLost);

    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
    } catch (err) {
      this.logger.warn({ error: (err as Error).name }, 'Realtime connection failed');
      client.end().catch(() => {});
      this.scheduleReconnect();
      return;
    }
    if (this.stopped) {
      await client.end().catch(() => {});
      return;
    }
    this.client = client;
    this.connected = true;
    this.retryMs = 1000;
    // A periodic query catches a connection that silently stopped delivering.
    this.healthTimer = setInterval(() => {
      const check = client.query('SELECT 1');
      const timeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), this.healthCheckMs).unref(),
      );
      Promise.race([check, timeout]).catch(() => {
        this.logger.warn('Realtime connection stopped answering');
        onLost();
      });
    }, this.healthCheckMs);
    this.healthTimer.unref();
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    const delay = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, 30_000);
    setTimeout(() => void this.connect(), delay).unref();
  }
}
