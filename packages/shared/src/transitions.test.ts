import { describe, expect, it } from 'vitest';
import { REQUEST_STATUSES } from './enums';
import { allowedTransitions, canTransition, TRANSITIONS, withinReopenWindow } from './transitions';

describe('request lifecycle', () => {
  it('lets a tenant cancel only while the request is open', () => {
    expect(canTransition('open', 'cancelled', 'tenant')).toBe(true);
    expect(canTransition('assigned', 'cancelled', 'tenant')).toBe(false);
  });

  it('does not let a tenant progress work', () => {
    expect(canTransition('assigned', 'in_progress', 'tenant')).toBe(false);
    expect(canTransition('in_progress', 'resolved', 'tenant')).toBe(false);
  });

  it('lets technicians work but not close or put a fresh assignment on hold', () => {
    expect(allowedTransitions('assigned', 'technician')).toEqual(['in_progress']);
    expect(canTransition('resolved', 'closed', 'technician')).toBe(false);
  });

  it('never leaves a terminal status', () => {
    for (const role of ['tenant', 'technician', 'manager'] as const) {
      expect(allowedTransitions('closed', role)).toEqual([]);
      expect(allowedTransitions('cancelled', role)).toEqual([]);
    }
  });

  it('only uses known statuses and has no self-loops or duplicates', () => {
    const seen = new Set<string>();
    for (const t of TRANSITIONS) {
      expect(REQUEST_STATUSES).toContain(t.from);
      expect(REQUEST_STATUSES).toContain(t.to);
      expect(t.from).not.toBe(t.to);
      const key = `${t.from}->${t.to}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });
});

describe('withinReopenWindow', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  it('is open for seven days after the fix', () => {
    expect(withinReopenWindow('2026-12-10T12:00:00Z', now)).toBe(true);
    expect(withinReopenWindow('2026-12-09T12:00:00Z', now)).toBe(true);
    expect(withinReopenWindow('2026-12-09T11:59:00Z', now)).toBe(false);
  });
  it('is closed for a request that was never fixed', () => {
    expect(withinReopenWindow(null, now)).toBe(false);
  });
});
