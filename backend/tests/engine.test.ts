import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  bucketForRuns,
  deliveryLabel,
  formatOvers,
  requiredRunRate,
  runRate,
  scorePrediction,
  shouldSwapStrike,
  validateDelivery,
  type DeliveryInput,
} from '../src/cricket/engine';
import { generateDelivery, seededRng } from '../src/simulator/generator';

const rules = { oversPerInnings: 20, maxWickets: 10 };
const d = (over: Partial<DeliveryInput>): DeliveryInput => ({
  batsmanRuns: 0,
  extras: 0,
  extraType: 'none',
  wicket: false,
  wicketType: null,
  ...over,
});

describe('delivery validation', () => {
  it('accepts legal deliveries and valid extras', () => {
    expect(validateDelivery(d({ batsmanRuns: 4 }))).toBeNull();
    expect(validateDelivery(d({ extraType: 'wide', extras: 1 }))).toBeNull();
    expect(validateDelivery(d({ extraType: 'noball', extras: 1, batsmanRuns: 6 }))).toBeNull();
    expect(validateDelivery(d({ extraType: 'bye', extras: 2 }))).toBeNull();
    expect(validateDelivery(d({ extraType: 'legbye', extras: 1 }))).toBeNull();
    expect(validateDelivery(d({ wicket: true, wicketType: 'bowled' }))).toBeNull();
  });

  it('rejects impossible deliveries', () => {
    expect(validateDelivery(d({ extraType: 'wide', extras: 0 }))).toMatch(/wide/i);
    expect(validateDelivery(d({ extraType: 'wide', extras: 1, batsmanRuns: 1 }))).toMatch(/Wides/i);
    expect(validateDelivery(d({ extraType: 'noball', extras: 0 }))).toMatch(/no-ball/i);
    expect(validateDelivery(d({ extraType: 'bye', extras: 0, batsmanRuns: 1 }))).toMatch(/Byes/i);
    expect(validateDelivery(d({ extraType: 'none', extras: 2 }))).toMatch(/extras must be 0/i);
    expect(validateDelivery(d({ batsmanRuns: 11 }))).toMatch(/between 0 and 10/i);
    expect(validateDelivery(d({ batsmanRuns: 6, extras: 6 }))).toMatch(/cannot exceed/i);
    expect(validateDelivery(d({ wicket: true, batsmanRuns: 1, wicketType: 'run out' }))).toMatch(/wicket/i);
    expect(validateDelivery(d({ wicket: true, extraType: 'wide', extras: 1, wicketType: 'stumped' }))).toMatch(/legal/i);
  });
});

describe('scoring engine', () => {
  it('legal delivery increments balls and runs', () => {
    const r = applyDelivery({ totalRuns: 10, wickets: 1, legalBalls: 6 }, d({ batsmanRuns: 4 }), rules);
    expect(r).toMatchObject({ totalRuns: 14, wickets: 1, legalBalls: 7, legalBall: true, runsOnBall: 4, overCompleted: false });
  });

  it('wides add runs and do not count as a legal ball', () => {
    const r = applyDelivery({ totalRuns: 10, wickets: 1, legalBalls: 6 }, d({ extraType: 'wide', extras: 1 }), rules);
    expect(r).toMatchObject({ totalRuns: 11, wickets: 1, legalBalls: 6, legalBall: false, overCompleted: false });
  });

  it('no-balls add bat runs + 1 extra and do not count as a legal ball', () => {
    const r = applyDelivery({ totalRuns: 0, wickets: 0, legalBalls: 0 }, d({ extraType: 'noball', extras: 1, batsmanRuns: 6 }), rules);
    expect(r).toMatchObject({ totalRuns: 7, legalBalls: 0, legalBall: false, runsOnBall: 7 });
  });

  it('byes and leg-byes count as legal balls and add runs', () => {
    const b = applyDelivery({ totalRuns: 5, wickets: 0, legalBalls: 3 }, d({ extraType: 'bye', extras: 2 }), rules);
    expect(b).toMatchObject({ totalRuns: 7, legalBalls: 4, legalBall: true, runsOnBall: 2 });
    const lb = applyDelivery({ totalRuns: 5, wickets: 0, legalBalls: 3 }, d({ extraType: 'legbye', extras: 1 }), rules);
    expect(lb).toMatchObject({ totalRuns: 6, legalBalls: 4, legalBall: true, runsOnBall: 1 });
  });

  it('wickets increment wickets and end the innings on all out', () => {
    const r = applyDelivery({ totalRuns: 50, wickets: 9, legalBalls: 30 }, d({ wicket: true, wicketType: 'bowled' }), rules);
    expect(r).toMatchObject({ wickets: 10, legalBalls: 31, inningsEnded: true, matchEnded: false });
  });

  it('over completes only on the sixth legal ball (extras do not complete it)', () => {
    const r = applyDelivery({ totalRuns: 0, wickets: 0, legalBalls: 5 }, d({ extraType: 'wide', extras: 1 }), rules);
    expect(r.overCompleted).toBe(false);
    expect(r.legalBalls).toBe(5);
    const r2 = applyDelivery({ totalRuns: 0, wickets: 0, legalBalls: 5 }, d({ batsmanRuns: 1 }), rules);
    expect(r2.overCompleted).toBe(true);
    expect(r2.legalBalls).toBe(6);
    const r3 = applyDelivery({ totalRuns: 0, wickets: 0, legalBalls: 11 }, d({ wicket: true, wicketType: 'lbw' }), rules);
    expect(r3.overCompleted).toBe(true);
    expect(r3.legalBalls).toBe(12);
  });

  it('innings ends after the allotted overs', () => {
    const r = applyDelivery({ totalRuns: 120, wickets: 4, legalBalls: 119 }, d({ batsmanRuns: 1 }), rules);
    expect(r).toMatchObject({ legalBalls: 120, inningsEnded: true, overCompleted: true, matchEnded: false });
  });

  it('second innings ends when the target is reached', () => {
    const chase = { ...rules, target: 121 };
    const r = applyDelivery({ totalRuns: 118, wickets: 3, legalBalls: 70 }, d({ batsmanRuns: 4 }), chase);
    expect(r).toMatchObject({ totalRuns: 122, inningsEnded: true, matchEnded: true });
    const r2 = applyDelivery({ totalRuns: 118, wickets: 3, legalBalls: 70 }, d({ batsmanRuns: 2 }), chase);
    expect(r2.inningsEnded).toBe(false);
    expect(r2.matchEnded).toBe(false);
  });

  it('never represents overs as a decimal number', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(1)).toBe('0.1');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(7)).toBe('1.1');
    expect(formatOvers(119)).toBe('19.5');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('computes run rate as runs / (legal balls / 6)', () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(60, 60)).toBe(6);
    expect(runRate(10, 7)).toBe(8.57);
    expect(runRate(100, 66)).toBe(9.09);
    expect(requiredRunRate(30, 18)).toBe(10);
    expect(requiredRunRate(10, 0)).toBe(0);
  });
});

describe('predictions scoring', () => {
  it('maps over runs to buckets', () => {
    expect(bucketForRuns(0)).toBe('0-5');
    expect(bucketForRuns(5)).toBe('0-5');
    expect(bucketForRuns(6)).toBe('6-10');
    expect(bucketForRuns(10)).toBe('6-10');
    expect(bucketForRuns(11)).toBe('11+');
    expect(bucketForRuns(30)).toBe('11+');
  });

  it('gives 10 for exact, 3 for adjacent and 0 otherwise', () => {
    expect(scorePrediction('0-5', 3)).toEqual({ points: 10, outcome: 'exact' });
    expect(scorePrediction('6-10', 10)).toEqual({ points: 10, outcome: 'exact' });
    expect(scorePrediction('11+', 17)).toEqual({ points: 10, outcome: 'exact' });
    expect(scorePrediction('6-10', 5)).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePrediction('0-5', 8)).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePrediction('11+', 9)).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePrediction('6-10', 14)).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePrediction('0-5', 12)).toEqual({ points: 0, outcome: 'miss' });
    expect(scorePrediction('11+', 4)).toEqual({ points: 0, outcome: 'miss' });
  });
});

describe('strike rotation and labels', () => {
  it('swaps strike on odd batsman runs and odd byes/leg-byes, not on wides', () => {
    expect(shouldSwapStrike(d({ batsmanRuns: 1 }))).toBe(true);
    expect(shouldSwapStrike(d({ batsmanRuns: 2 }))).toBe(false);
    expect(shouldSwapStrike(d({ extraType: 'bye', extras: 1 }))).toBe(true);
    expect(shouldSwapStrike(d({ extraType: 'legbye', extras: 2 }))).toBe(false);
    expect(shouldSwapStrike(d({ extraType: 'wide', extras: 1 }))).toBe(false);
    expect(shouldSwapStrike(d({ extraType: 'noball', extras: 1, batsmanRuns: 3 }))).toBe(true);
  });

  it('labels deliveries for the UI', () => {
    expect(deliveryLabel(d({ batsmanRuns: 4 }))).toBe('4');
    expect(deliveryLabel(d({ wicket: true, wicketType: 'bowled' }))).toBe('W');
    expect(deliveryLabel(d({ extraType: 'wide', extras: 1 }))).toBe('wd');
    expect(deliveryLabel(d({ extraType: 'wide', extras: 2 }))).toBe('2wd');
    expect(deliveryLabel(d({ extraType: 'noball', extras: 1, batsmanRuns: 1 }))).toBe('1nb');
    expect(deliveryLabel(d({ extraType: 'bye', extras: 2 }))).toBe('2b');
    expect(deliveryLabel(d({ extraType: 'legbye', extras: 1 }))).toBe('1lb');
    expect(deliveryLabel(d({ batsmanRuns: 0 }))).toBe('0');
  });
});

describe('simulator generator', () => {
  it('always produces valid deliveries and covers extras, boundaries and wickets', () => {
    const rng = seededRng(42);
    const seen = { wide: 0, noball: 0, bye: 0, legbye: 0, wicket: 0, four: 0, six: 0 };
    for (let i = 0; i < 4000; i++) {
      const del = generateDelivery(rng);
      expect(validateDelivery(del)).toBeNull();
      if (del.extraType === 'wide') seen.wide++;
      if (del.extraType === 'noball') seen.noball++;
      if (del.extraType === 'bye') seen.bye++;
      if (del.extraType === 'legbye') seen.legbye++;
      if (del.wicket) seen.wicket++;
      if (del.batsmanRuns === 4) seen.four++;
      if (del.batsmanRuns === 6) seen.six++;
    }
    expect(seen.wide).toBeGreaterThan(20);
    expect(seen.noball).toBeGreaterThan(10);
    expect(seen.bye).toBeGreaterThan(3);
    expect(seen.legbye).toBeGreaterThan(10);
    expect(seen.wicket).toBeGreaterThan(50);
    expect(seen.four).toBeGreaterThan(100);
    expect(seen.six).toBeGreaterThan(50);
  });
});
