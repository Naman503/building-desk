import type { RequestSummary } from '@building-desk/shared';
import { homeSections } from './home';

const request = (id: string, status: RequestSummary['status']): RequestSummary =>
  ({
    id,
    ref: `BD-${id}`,
    title: `Request ${id}`,
    category: 'plumbing',
    urgency: 'medium',
    status,
    assignee: null,
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    resolvedAt: null,
  }) as RequestSummary;

describe('homeSections', () => {
  it('gives the newest moving request the big card and lists the rest', () => {
    const a = request('1', 'in_progress');
    const b = request('2', 'open');
    expect(homeSections([a, b], [])).toEqual({ hero: a, rest: [b] });
  });

  it('shows a repair waiting for an answer only as its question card', () => {
    const asking = request('1', 'resolved');
    const open = request('2', 'open');
    expect(homeSections([asking, open], [asking])).toEqual({ hero: open, rest: [] });
  });

  it('has no big card when the newest request is finished', () => {
    const done = request('1', 'closed');
    const open = request('2', 'open');
    expect(homeSections([done, open], [])).toEqual({ hero: null, rest: [done, open] });
  });

  it('is empty with no requests', () => {
    expect(homeSections([], [])).toEqual({ hero: null, rest: [] });
  });
});
