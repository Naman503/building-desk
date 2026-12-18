import { describe, expect, it } from 'vitest';
import { memoryNeededGb, modelKinds, parseParameters, resourceTier } from './local-models';

describe('local models', () => {
  it('estimates memory and the kind of computer it needs', () => {
    expect(memoryNeededGb(2_500_000_000)).toBe(3.5);
    expect(resourceTier(memoryNeededGb(806_000_000))).toBe('light');
    expect(resourceTier(memoryNeededGb(5_200_000_000))).toBe('medium');
    expect(resourceTier(memoryNeededGb(9_300_000_000))).toBe('heavy');
    expect(resourceTier(memoryNeededGb(14_000_000_000))).toBe('very_heavy');
  });

  it('reads parameter counts', () => {
    expect(parseParameters('9.0B')).toBe(9);
    expect(parseParameters('806M')).toBeCloseTo(0.806);
    expect(parseParameters('')).toBeNull();
  });

  it('sorts a model into kinds from its capabilities', () => {
    expect(modelKinds('qwen3:4b', ['completion', 'tools', 'thinking'])).toEqual([
      'chat',
      'reasoning',
      'tools',
    ]);
    expect(modelKinds('nomic-embed-text', ['embedding'])).toEqual(['embedding']);
    expect(modelKinds('qwen2.5-coder:7b', undefined)).toEqual(['chat', 'code']);
  });
});
