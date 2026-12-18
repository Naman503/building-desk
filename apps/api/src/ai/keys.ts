import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { KeyedProvider } from '@building-desk/shared';
import { eq } from 'drizzle-orm';
import type { Db, DbOrTx } from '../db/client';
import { aiProviderKeys } from '../db/schema';
import type { Logger } from '../lib/logger';

const VERSION = 'v1';

type Saved = { key: string | null; last4: string };

/**
 * Provider keys that admins saved in the portal. They are stored encrypted (AES-256-GCM, a
 * fresh 12-byte nonce each time, the provider name bound in as associated data so a stored
 * value cannot be moved to another provider) under a key derived from AI_KEYS_SECRET.
 * Decrypted keys live only in this process's memory; the API never returns them.
 */
export class AiKeyStore {
  private readonly cipherKey: Buffer | null;
  private readonly exampleSecret: boolean;
  private saved = new Map<KeyedProvider, Saved>();
  /** Bumped by every change here, so a reload that read the table before it is thrown away. */
  private version = 0;

  constructor(
    secret: string | undefined,
    private readonly logger?: Logger,
  ) {
    this.exampleSecret = Boolean(secret && /change-me|replace-with/i.test(secret));
    this.cipherKey = secret
      ? Buffer.from(hkdfSync('sha256', secret, 'building-desk', 'ai-provider-keys', 32))
      : null;
  }

  /** The secret is the example from the repository (fine for a demo, not for real keys). */
  get weak() {
    return this.exampleSecret;
  }

  /** Whether keys can be saved: the server has a secret to encrypt them with. */
  get enabled() {
    return this.cipherKey !== null;
  }

  /** The usable key for a provider, or undefined. */
  get(provider: KeyedProvider) {
    return this.saved.get(provider)?.key ?? undefined;
  }

  /** What may be shown about a saved key: its last four characters, and whether it is readable. */
  info(provider: KeyedProvider) {
    const s = this.saved.get(provider);
    return s ? { last4: s.last4, unreadable: s.key === null } : null;
  }

  /** Reads every saved key. Run at start and every so often, so all API instances agree. */
  async load(db: Db) {
    const started = this.version;
    const rows = await db.select().from(aiProviderKeys);
    if (this.version !== started) return;
    const next = new Map<KeyedProvider, Saved>();
    for (const row of rows) {
      if (row.provider === 'local') continue;
      next.set(row.provider, { key: this.decrypt(row.provider, row.ciphertext), last4: row.last4 });
    }
    this.saved = next;
  }

  /** Writes the encrypted key. Call `remember` once the transaction has committed. */
  async save(db: DbOrTx, provider: KeyedProvider, key: string, adminId: string) {
    if (!this.cipherKey) throw new Error('AI_KEYS_SECRET is not set');
    const last4 = key.slice(-4);
    const values = {
      provider,
      ciphertext: this.encrypt(provider, key),
      last4,
      updatedBy: adminId,
      updatedAt: new Date(),
    };
    await db
      .insert(aiProviderKeys)
      .values(values)
      .onConflictDoUpdate({ target: aiProviderKeys.provider, set: values });
    return last4;
  }

  /** Deletes the stored key. Call `forget` once the transaction has committed. */
  async remove(db: DbOrTx, provider: KeyedProvider) {
    const deleted = await db
      .delete(aiProviderKeys)
      .where(eq(aiProviderKeys.provider, provider))
      .returning({ provider: aiProviderKeys.provider });
    return deleted.length > 0;
  }

  remember(provider: KeyedProvider, key: string) {
    this.version++;
    this.saved.set(provider, { key, last4: key.slice(-4) });
  }

  forget(provider: KeyedProvider) {
    this.version++;
    this.saved.delete(provider);
  }

  private encrypt(provider: string, plain: string) {
    if (!this.cipherKey) throw new Error('AI_KEYS_SECRET is not set');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.cipherKey, iv);
    cipher.setAAD(Buffer.from(provider));
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
  }

  /** Null when the value cannot be decrypted: no secret, a changed secret, or tampering. */
  private decrypt(provider: string, stored: string) {
    if (!this.cipherKey) return null;
    const [version, data] = stored.split(':');
    if (version !== VERSION || !data) return null;
    try {
      const raw = Buffer.from(data, 'base64');
      if (raw.length < 29) return null;
      const decipher = createDecipheriv('aes-256-gcm', this.cipherKey, raw.subarray(0, 12), {
        authTagLength: 16,
      });
      decipher.setAAD(Buffer.from(provider));
      decipher.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    } catch {
      this.logger?.warn({ provider }, 'A saved AI key could not be decrypted');
      return null;
    }
  }
}
