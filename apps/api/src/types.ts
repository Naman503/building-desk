import type { Role } from '@building-desk/shared';
import type { AiConnector } from './ai/providers';
import type { Db } from './db/client';
import type { Env } from './env';
import type { Logger } from './lib/logger';
import type { LimitStore } from './lib/rate-limit';
import type { RealtimeHub } from './realtime/hub';
import type { PhotoStore } from './storage/photo-store';

/** The signed-in user, loaded fresh from the database on every request. */
export type AuthUser = {
  id: string;
  role: Role;
  name: string;
  email: string;
  /** Tenants: their unit. Staff: null. */
  unit: {
    id: string;
    label: string;
    buildingId: string;
    buildingName: string;
  } | null;
  /** Staff: buildings they work in. Tenants: the building of their unit. */
  buildingIds: string[];
};

export type Deps = {
  db: Db;
  env: Env;
  logger: Logger;
  realtime: RealtimeHub;
  photos: PhotoStore;
  /** Rate-limit counts: shared through Postgres in the server, in memory in tests. */
  limits: LimitStore;
  /** Opens the admin's chosen AI provider; tests pass a fake. */
  ai: AiConnector;
};

export type AppEnv = {
  Variables: {
    requestId: string;
    deps: Deps;
    user: AuthUser;
    /** The access token's session (refresh token family) and when the token expires. */
    session: { familyId: string; expiresAt: number };
  };
};
