// Seeded random numbers, so every run can be reproduced exactly.
export function rng(seed = 42) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export const pick = (r, list) => list[Math.floor(r() * list.length)];
