import { describe, expect, it } from 'vitest';
import {
  acceptInviteBodySchema,
  createRequestBodySchema,
  passwordSchema,
  userSchema,
} from './schemas';

describe('passwordSchema', () => {
  it('rejects short or letters-only passwords', () => {
    expect(passwordSchema.safeParse('short1').success).toBe(false);
    expect(passwordSchema.safeParse('onlyletterslong').success).toBe(false);
  });
  it('accepts a passphrase with a number or symbol', () => {
    expect(passwordSchema.safeParse('correct horse battery').success).toBe(true);
    expect(passwordSchema.safeParse('leakytap2026').success).toBe(true);
  });
});

describe('createRequestBodySchema', () => {
  it('trims input and rejects unknown categories', () => {
    const ok = createRequestBodySchema.parse({
      title: '  Leaking tap ',
      description: 'The kitchen tap drips all night.',
      category: 'plumbing',
      urgency: 'medium',
    });
    expect(ok.title).toBe('Leaking tap');
    expect(createRequestBodySchema.safeParse({ ...ok, category: 'magic' }).success).toBe(false);
  });
});

describe('userSchema', () => {
  it('reads a profile saved before buildings had a style', () => {
    const user = userSchema.parse({
      id: crypto.randomUUID(),
      email: 'ana@example.com',
      name: 'Ana',
      role: 'tenant',
      unit: { id: crypto.randomUUID(), label: '2A', buildingName: 'Maple Court' },
      buildingIds: [],
    });
    expect(user.unit?.buildingStyle).toBe('block');
  });
});

describe('acceptInviteBodySchema', () => {
  it('normalises the code and email', () => {
    const parsed = acceptInviteBodySchema.parse({
      code: ' ab12cd34 ',
      email: ' Tenant@Example.COM ',
      password: 'correct horse battery',
    });
    expect(parsed.code).toBe('AB12CD34');
    expect(parsed.email).toBe('tenant@example.com');
  });
});

describe('form messages', () => {
  it('tells a person what to change, not what the validator expected', () => {
    const result = createRequestBodySchema.safeParse({
      title: 'Hi',
      description: 'Short',
      category: 'plumbing',
      urgency: 'low',
    });
    expect(result.success).toBe(false);
    const messages = Object.fromEntries(
      (result.error?.issues ?? []).map((i) => [String(i.path[0]), i.message]),
    );
    expect(messages).toEqual({
      title: 'Use at least 3 characters',
      description: 'Use at least 10 characters',
    });
  });
});
