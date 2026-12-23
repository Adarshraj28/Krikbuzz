import type { DeliveryInput, ExtraType } from '../cricket/engine';

export type RandomSource = () => number;

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'stumped', 'run out'];

/**
 * Controlled probability model for the demo match simulator.
 * Tuned like a T20 innings: mostly singles and dots, regular boundaries,
 * a wicket roughly every 20-25 balls, and a few extras.
 */
export function generateDelivery(rng: RandomSource = Math.random): DeliveryInput {
  const r = rng();

  if (r < 0.025) {
    return { batsmanRuns: 0, extras: rng() < 0.15 ? 2 : 1, extraType: 'wide', wicket: false, wicketType: null };
  }
  if (r < 0.043) {
    const bat = rng() < 0.3 ? 1 : 0;
    return { batsmanRuns: bat, extras: 1, extraType: 'noball', wicket: false, wicketType: null };
  }
  if (r < 0.051) {
    return { batsmanRuns: 0, extras: rng() < 0.2 ? 2 : 1, extraType: 'bye', wicket: false, wicketType: null };
  }
  if (r < 0.071) {
    return { batsmanRuns: 0, extras: rng() < 0.2 ? 2 : 1, extraType: 'legbye', wicket: false, wicketType: null };
  }

  // Legal delivery
  const r2 = rng();
  if (r2 < 0.045) {
    const type = WICKET_TYPES[Math.floor(rng() * WICKET_TYPES.length) % WICKET_TYPES.length];
    return { batsmanRuns: 0, extras: 0, extraType: 'none', wicket: true, wicketType: type };
  }
  const r3 = rng();
  let runs: number;
  if (r3 < 0.3) runs = 0;
  else if (r3 < 0.63) runs = 1;
  else if (r3 < 0.73) runs = 2;
  else if (r3 < 0.745) runs = 3;
  else if (r3 < 0.89) runs = 4;
  else runs = 6;
  return { batsmanRuns: runs, extras: 0, extraType: 'none', wicket: false, wicketType: null };
}

/** Deterministic PRNG (mulberry32) used by tests and reproducible admin ticks. */
export function seededRng(seed: number): RandomSource {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULT_DELIVERY: DeliveryInput = { batsmanRuns: 1, extras: 0, extraType: 'none', wicket: false, wicketType: null };

export function coerceExtraType(v: unknown): ExtraType | null {
  return v === 'none' || v === 'wide' || v === 'noball' || v === 'bye' || v === 'legbye' ? v : null;
}
