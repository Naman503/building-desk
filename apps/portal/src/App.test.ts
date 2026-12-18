import { describe, expect, it } from 'vitest';
import { allowed, homeFor } from './App';

describe('page access by role', () => {
  it('keeps admins on system settings and staff on building pages', () => {
    expect(allowed('admin', 'admin')).toBe(true);
    expect(allowed('admin', 'staff')).toBe(false);
    expect(allowed('manager', 'staff')).toBe(true);
    expect(allowed('technician', 'staff')).toBe(true);
    expect(allowed('technician', 'manager')).toBe(false);
    expect(allowed('manager', 'admin')).toBe(false);
  });

  it('sends each role somewhere it may be, so a redirect never loops', () => {
    for (const role of ['technician', 'manager', 'admin'] as const) {
      const home = homeFor(role);
      const audience = home === '/' ? 'staff' : 'admin';
      expect(allowed(role, audience), role).toBe(true);
    }
  });
});
