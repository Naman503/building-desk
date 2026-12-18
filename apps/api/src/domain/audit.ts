import type { AuditAction } from '@building-desk/shared';
import type { DbOrTx } from '../db/client';
import { auditLog } from '../db/schema';

/** Records an account, invite or settings change for the admin's activity list. */
export async function audit(
  db: DbOrTx,
  actorId: string,
  action: AuditAction,
  extra: { subjectId?: string; data?: Record<string, string | null> } = {},
) {
  await db.insert(auditLog).values({
    actorId,
    action,
    subjectId: extra.subjectId ?? null,
    data: extra.data ?? {},
  });
}
