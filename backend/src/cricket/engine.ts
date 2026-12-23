/**
 * Pure cricket scoring engine. No I/O here so it can be unit tested exhaustively.
 */

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export const EXTRA_TYPES: ExtraType[] = ['none', 'wide', 'noball', 'bye', 'legbye'];

export interface DeliveryInput {
  batsmanRuns: number;
  extras: number;
  extraType: ExtraType;
  wicket: boolean;
  wicketType?: string | null;
}

export interface ScoreState {
  totalRuns: number;
  wickets: number;
  legalBalls: number;
}

export interface MatchRules {
  oversPerInnings: number;
  maxWickets: number;
  /** Chase target (first innings runs + 1). Present only in the second innings. */
  target?: number | null;
}

export interface ApplyDeliveryResult extends ScoreState {
  legalBall: boolean;
  runsOnBall: number;
  overCompleted: boolean;
  inningsEnded: boolean;
  matchEnded: boolean;
}

export const MAX_RUNS_PER_DELIVERY = 10;

export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'wide' && extraType !== 'noball';
}

/** Runs credited to the batsman (no-balls count, byes/leg-byes/wides do not). */
export function batsmanRunsCredited(delivery: DeliveryInput): number {
  return delivery.extraType === 'none' || delivery.extraType === 'noball' ? delivery.batsmanRuns : 0;
}

/** Validate a delivery before it enters the pipeline. Returns an error string or null. */
export function validateDelivery(d: DeliveryInput): string | null {
  if (!d || typeof d !== 'object') return 'Delivery must be an object';
  if (!EXTRA_TYPES.includes(d.extraType)) return `Invalid extraType: ${String(d.extraType)}`;
  if (!Number.isInteger(d.batsmanRuns) || d.batsmanRuns < 0 || d.batsmanRuns > MAX_RUNS_PER_DELIVERY) {
    return 'batsmanRuns must be an integer between 0 and 10';
  }
  if (!Number.isInteger(d.extras) || d.extras < 0 || d.extras > MAX_RUNS_PER_DELIVERY) {
    return 'extras must be an integer between 0 and 10';
  }
  if (d.batsmanRuns + d.extras > MAX_RUNS_PER_DELIVERY) {
    return `Total runs on a delivery cannot exceed ${MAX_RUNS_PER_DELIVERY}`;
  }
  if (typeof d.wicket !== 'boolean') return 'wicket must be a boolean';

  switch (d.extraType) {
    case 'wide':
      if (d.batsmanRuns !== 0) return 'Wides cannot include runs off the bat';
      if (d.extras < 1) return 'A wide must include at least 1 extra run';
      break;
    case 'noball':
      if (d.extras < 1) return 'A no-ball must include at least 1 extra run';
      break;
    case 'bye':
    case 'legbye':
      if (d.batsmanRuns !== 0) return 'Byes and leg-byes cannot include runs off the bat';
      if (d.extras < 1) return 'Byes and leg-byes must include at least 1 run';
      break;
    case 'none':
      if (d.extras !== 0) return 'extras must be 0 when extraType is none';
      break;
  }

  if (d.wicket && d.batsmanRuns !== 0) return 'A wicket delivery cannot include runs off the bat';
  if (d.wicket && d.extraType !== 'none') return 'Simulated wickets are only supported on legal deliveries';
  return null;
}

/** Total runs on a delivery (runs off the bat + extras). */
export function deliveryRuns(d: DeliveryInput): number {
  return d.batsmanRuns + d.extras;
}

/** Apply one delivery to the innings score state. */
export function applyDelivery(state: ScoreState, delivery: DeliveryInput, rules: MatchRules): ApplyDeliveryResult {
  const legalBall = isLegalDelivery(delivery.extraType);
  const totalRuns = state.totalRuns + deliveryRuns(delivery);
  const wickets = state.wickets + (delivery.wicket ? 1 : 0);
  const legalBalls = state.legalBalls + (legalBall ? 1 : 0);

  const overCompleted = legalBall && legalBalls % 6 === 0;
  const oversDone = legalBalls >= rules.oversPerInnings * 6;
  const allOut = wickets >= rules.maxWickets;
  const chased = rules.target != null && totalRuns >= rules.target;
  const inningsEnded = oversDone || allOut || chased;
  const matchEnded = rules.target != null && inningsEnded;

  return {
    totalRuns,
    wickets,
    legalBalls,
    legalBall,
    runsOnBall: deliveryRuns(delivery),
    overCompleted,
    inningsEnded,
    matchEnded,
  };
}

/** Current (in-progress) over index as a whole number of completed overs. */
export function completedOvers(legalBalls: number): number {
  return Math.floor(legalBalls / 6);
}

/** Cricket over notation, e.g. 7 legal balls -> "1.1". Never a decimal number. */
export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.trunc(legalBalls));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function runRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return round2(totalRuns / (legalBalls / 6));
}

export function requiredRunRate(runsNeeded: number, ballsRemaining: number): number {
  if (ballsRemaining <= 0) return 0;
  return round2(runsNeeded / (ballsRemaining / 6));
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Balls remaining in the innings. */
export function ballsRemaining(legalBalls: number, oversPerInnings: number): number {
  return Math.max(0, oversPerInnings * 6 - legalBalls);
}

// ---------------------------------------------------------------------------
// Over prediction buckets
// ---------------------------------------------------------------------------

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export function isBucket(value: unknown): value is Bucket {
  return typeof value === 'string' && (BUCKETS as readonly string[]).includes(value);
}

export function bucketForRuns(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export interface PredictionScore {
  points: number;
  outcome: 'exact' | 'adjacent' | 'miss';
}

/** Exact bucket = 10 points, adjacent bucket = 3 points, otherwise 0. */
export function scorePrediction(predicted: Bucket, actualRuns: number): PredictionScore {
  const actual = bucketForRuns(actualRuns);
  const pIdx = BUCKETS.indexOf(predicted);
  const aIdx = BUCKETS.indexOf(actual);
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return { points: 10, outcome: 'exact' };
  if (diff === 1) return { points: 3, outcome: 'adjacent' };
  return { points: 0, outcome: 'miss' };
}

/** True when a delivery should swap the striker (odd runs run by the batsmen). */
export function shouldSwapStrike(delivery: DeliveryInput): boolean {
  if (delivery.extraType === 'wide') return false;
  if (delivery.extraType === 'bye' || delivery.extraType === 'legbye') return delivery.extras % 2 === 1;
  return delivery.batsmanRuns % 2 === 1;
}

/** Operator-facing label for a delivery, e.g. "4", "W", "wd", "1nb", "2b", "1lb", "0". */
export function deliveryLabel(d: DeliveryInput): string {
  if (d.wicket) return 'W';
  switch (d.extraType) {
    case 'wide':
      return d.extras > 1 ? `${d.extras}wd` : 'wd';
    case 'noball':
      return d.batsmanRuns > 0 ? `${d.batsmanRuns}nb` : 'nb';
    case 'bye':
      return `${d.extras}b`;
    case 'legbye':
      return `${d.extras}lb`;
    default:
      return String(d.batsmanRuns);
  }
}
