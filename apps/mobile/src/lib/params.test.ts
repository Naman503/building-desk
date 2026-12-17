import {
  categoryFromParam,
  flagFromParam,
  higherUrgency,
  titleFromParam,
  urgencyFromParam,
} from './params';

describe('categoryFromParam', () => {
  it('accepts a known category', () => {
    expect(categoryFromParam('plumbing')).toBe('plumbing');
    expect(categoryFromParam(['hvac', 'other'])).toBe('hvac');
  });

  it('ignores anything else', () => {
    expect(categoryFromParam(undefined)).toBeNull();
    expect(categoryFromParam('')).toBeNull();
    expect(categoryFromParam('flood')).toBeNull();
    expect(categoryFromParam('constructor')).toBeNull();
  });
});

describe('urgencyFromParam', () => {
  it('accepts a known urgency and nothing else', () => {
    expect(urgencyFromParam('emergency')).toBe('emergency');
    expect(urgencyFromParam('urgent')).toBeNull();
    expect(urgencyFromParam(undefined)).toBeNull();
  });
});

describe('titleFromParam', () => {
  it('trims and shortens to what the form accepts', () => {
    expect(titleFromParam('  No hot water ')).toBe('No hot water');
    expect(titleFromParam('x'.repeat(200))).toHaveLength(120);
    expect(titleFromParam(undefined)).toBe('');
  });
});

describe('flagFromParam', () => {
  it('is on only for exactly "1"', () => {
    expect(flagFromParam('1')).toBe(true);
    expect(flagFromParam(['1', '0'])).toBe(true);
    expect(flagFromParam('true')).toBe(false);
    expect(flagFromParam(undefined)).toBe(false);
  });
});

describe('higherUrgency', () => {
  it('keeps the more urgent of the two', () => {
    expect(higherUrgency('low', 'emergency')).toBe('emergency');
    expect(higherUrgency('high', 'medium')).toBe('high');
    expect(higherUrgency('medium', 'medium')).toBe('medium');
  });
});
