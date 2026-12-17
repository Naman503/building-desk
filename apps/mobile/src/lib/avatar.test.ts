import { avatarLook } from './avatar';

describe('avatarLook', () => {
  it('gives a name the same face every time, whatever the case or spacing', () => {
    expect(avatarLook('Tom Okafor')).toEqual(avatarLook(' tom okafor '));
  });

  it('gives different people different faces', () => {
    const names = ['Tom Okafor', 'Priya Nair', 'Ana Silva', 'Ben Carter', 'Maya Fernandes'];
    const looks = new Set(names.map((n) => JSON.stringify(avatarLook(n))));
    expect(looks.size).toBe(names.length);
  });

  it('always picks a known colour and hair style', () => {
    for (const name of ['', 'Ö', 'a'.repeat(300)]) {
      const look = avatarLook(name);
      expect(look.skin).toMatch(/^#[0-9A-F]{6}$/);
      expect(['short', 'long', 'bob', 'bun', 'curly']).toContain(look.style);
    }
  });
});
