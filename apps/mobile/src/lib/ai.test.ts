import type { Triage } from '@building-desk/shared';
import { applyTriage, triageChanges } from './ai';

const suggestion: Triage = {
  title: 'Ceiling leak',
  category: 'plumbing',
  urgency: 'high',
  source: 'ai',
};

describe('applyTriage', () => {
  it('fills an empty title and takes the kind and urgency', () => {
    expect(
      applyTriage(suggestion, { title: ' ', category: null, urgency: 'medium' }, null),
    ).toEqual({
      title: 'Ceiling leak',
      category: 'plumbing',
      urgency: 'high',
    });
  });

  it("keeps the tenant's own title", () => {
    const next = applyTriage(
      suggestion,
      { title: 'Bathroom ceiling', category: null, urgency: 'low' },
      null,
    );
    expect(next.title).toBe('Bathroom ceiling');
  });

  it('never lowers the urgency the tenant arrived with', () => {
    const next = applyTriage(
      suggestion,
      { title: '', category: null, urgency: 'emergency' },
      'emergency',
    );
    expect(next.urgency).toBe('emergency');
  });
});

describe('triageChanges', () => {
  it('is false once the form already matches the suggestion', () => {
    expect(
      triageChanges(suggestion, { title: 'Leak', category: 'plumbing', urgency: 'high' }, null),
    ).toBe(false);
    expect(
      triageChanges(suggestion, { title: 'Leak', category: 'plumbing', urgency: 'low' }, null),
    ).toBe(true);
  });
});
