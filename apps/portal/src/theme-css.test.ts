import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { palettes } from '@building-desk/shared';
import { describe, expect, it } from 'vitest';

/** index.css repeats the shared palettes as CSS variables; this keeps the two from drifting. */
const css = readFileSync(join(__dirname, 'index.css'), 'utf8');
const block = (start: string) => {
  const from = css.indexOf(start);
  return css.slice(from, css.indexOf('\n}', from));
};
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

describe('index.css colours', () => {
  for (const [name, start] of [
    ['light', '@theme {'],
    ['dark', '[data-theme="dark"] {'],
  ] as const) {
    it(`match the ${name} palette`, () => {
      const section = block(start);
      for (const [key, value] of Object.entries(palettes[name])) {
        expect(section, `--color-${kebab(key)}`).toContain(
          `--color-${kebab(key)}: ${value.toLowerCase()};`,
        );
      }
    });
  }
});
