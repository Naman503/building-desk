import { describe, expect, it } from 'vitest';
import { actionLabel, orderActions } from './actions';

describe('orderActions', () => {
  it('puts the forward move first and cancelling last', () => {
    expect(orderActions('open', ['cancelled', 'on_hold', 'in_progress'])).toEqual([
      'in_progress',
      'on_hold',
      'cancelled',
    ]);
    expect(orderActions('in_progress', ['on_hold', 'resolved'])).toEqual(['resolved', 'on_hold']);
  });

  it('makes closing, not reopening, the main move on a resolved request', () => {
    expect(orderActions('resolved', ['in_progress', 'closed'])).toEqual(['closed', 'in_progress']);
  });
});

describe('actionLabel', () => {
  it('names the move after where the request is now', () => {
    expect(actionLabel('assigned', 'in_progress')).toBe('Start work');
    expect(actionLabel('resolved', 'in_progress')).toBe('Reopen');
    expect(actionLabel('on_hold', 'in_progress')).toBe('Resume work');
    expect(actionLabel('in_progress', 'resolved')).toBe('Mark resolved');
  });
});
