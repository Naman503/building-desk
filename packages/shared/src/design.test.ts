import { describe, expect, it } from 'vitest';
import { contrast, palettes, type Tone, toneColors, trackerState } from './design';
import { REQUEST_STATUSES } from './enums';

const TONES: Tone[] = ['neutral', 'brand', 'glow', 'ok', 'hold', 'alarm'];

describe.each(Object.entries(palettes))('%s theme contrast (WCAG AA)', (_name, p) => {
  it('body and secondary text are readable on every surface', () => {
    for (const surface of [p.paper, p.panel, p.raise]) {
      expect(contrast(p.ink, surface)).toBeGreaterThanOrEqual(7);
      expect(contrast(p.muted, surface)).toBeGreaterThanOrEqual(4.5);
      // Faint is still used for real text (times, "Unassigned", placeholders), so it must pass too.
      expect(contrast(p.faint, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('text on buttons is readable', () => {
    expect(contrast(p.brandInk, p.brand)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.paper, p.ink)).toBeGreaterThanOrEqual(7);
  });

  it.each(TONES)('%s badge text is readable on its own background', (tone) => {
    const c = toneColors(p, tone);
    expect(contrast(c.text, c.soft)).toBeGreaterThanOrEqual(4.5);
  });

  it('links and accents in brand colour are readable on panels', () => {
    expect(contrast(p.brandText, p.panel)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('repair tracker', () => {
  it('gives every status a step', () => {
    for (const s of REQUEST_STATUSES) expect(trackerState(s).current).toBeGreaterThanOrEqual(0);
  });

  it('moves forward as work progresses and pauses on hold', () => {
    expect(trackerState('open').current).toBe(0);
    expect(trackerState('assigned').current).toBe(1);
    expect(trackerState('in_progress')).toMatchObject({ current: 2, paused: false });
    expect(trackerState('on_hold')).toMatchObject({ current: 2, paused: true });
    expect(trackerState('resolved')).toMatchObject({ current: 3, complete: false });
    expect(trackerState('closed')).toMatchObject({ current: 3, complete: true });
    expect(trackerState('cancelled').cancelled).toBe(true);
  });
});
