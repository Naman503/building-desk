/** A drawn face for a person, picked from their name so it is the same on every screen. */
export type AvatarLook = {
  skin: string;
  hair: string;
  style: 'short' | 'long' | 'bob' | 'bun' | 'curly';
  shirt: string;
  background: string;
};

const SKINS = ['#F2C9A5', '#D9A47C', '#B57B55', '#8D5A3B', '#6B4128'];
const HAIRS = ['#2A1D17', '#4A2F22', '#7A4A2A', '#B56A3A', '#1E1E24'];
const STYLES: AvatarLook['style'][] = ['short', 'long', 'bob', 'bun', 'curly'];
const SHIRTS = ['#1F4BFF', '#FF6A3D', '#1E8E5A', '#B07A00', '#121722'];
const BACKGROUNDS = ['#E7ECFF', '#FFE3D8', '#DDF2E6', '#FFF0C7', '#ECE9E3'];

/** A small, stable hash: the same name always gives the same number. */
function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text.trim().toLowerCase()) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const pick = <T>(list: readonly T[], n: number, salt: number) =>
  list[Math.floor(n / salt) % list.length] as T;

export function avatarLook(name: string): AvatarLook {
  const n = hash(name);
  return {
    skin: pick(SKINS, n, 1),
    hair: pick(HAIRS, n, 7),
    style: pick(STYLES, n, 53),
    shirt: pick(SHIRTS, n, 397),
    background: pick(BACKGROUNDS, n, 2909),
  };
}
