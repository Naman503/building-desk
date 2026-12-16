import type { RequestSummary } from '@building-desk/shared';
import { describe, expect, it } from 'vitest';
import { canDrop, placeCards } from './BoardPage';

const card = (status: RequestSummary['status']) => ({ status }) as RequestSummary;

describe('board drop rules', () => {
  it('lets a manager assign an open request by dropping it on Assigned', () => {
    expect(canDrop(card('open'), 'assigned', 'manager')).toBe(true);
    expect(canDrop(card('open'), 'assigned', 'technician')).toBe(false);
  });

  it('follows the shared transition table for everything else', () => {
    expect(canDrop(card('assigned'), 'in_progress', 'technician')).toBe(true);
    expect(canDrop(card('in_progress'), 'resolved', 'technician')).toBe(true);
    expect(canDrop(card('assigned'), 'on_hold', 'technician')).toBe(false);
    expect(canDrop(card('open'), 'in_progress', 'manager')).toBe(false);
    expect(canDrop(card('resolved'), 'open', 'manager')).toBe(false);
  });

  it('ignores a drop back on the same column', () => {
    expect(canDrop(card('in_progress'), 'in_progress', 'manager')).toBe(false);
  });
});

describe('board card placement', () => {
  const at = (id: string, status: RequestSummary['status'], updatedAt: string) =>
    ({ id, status, updatedAt }) as RequestSummary;

  it('shows a card that is being moved only in its new column', () => {
    const cards = placeCards([at('a', 'open', '1')], { a: 'assigned' });
    expect(cards('open')).toEqual([]);
    expect(cards('assigned').map((r) => r.id)).toEqual(['a']);
  });

  it('shows a card once when a refresh briefly lists it in two columns', () => {
    const items = [at('a', 'open', '1'), at('a', 'assigned', '2')];
    const cards = placeCards(items, {});
    expect(cards('open')).toEqual([]);
    expect(cards('assigned')).toHaveLength(1);
    // While the move is pending, the copy with the new status wins even if it looks older.
    const moving = placeCards([at('a', 'in_progress', '1'), at('a', 'assigned', '2')], {
      a: 'in_progress',
    });
    expect(moving('in_progress')).toHaveLength(1);
    expect(moving('assigned')).toEqual([]);
  });
});
