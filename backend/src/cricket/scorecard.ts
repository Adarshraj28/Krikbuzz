import {
  ballsRemaining,
  deliveryLabel,
  formatOvers,
  requiredRunRate,
  runRate,
  type ExtraType,
} from './engine';
import { BOWLER_ORDER, squadFor } from './teams';

export interface EngineState {
  strikerIndex: number;
  nonStrikerIndex: number;
  nextBatsmanIndex: number;
  bowlerIndex: number;
}

export function defaultEngineState(): EngineState {
  return { strikerIndex: 0, nonStrikerIndex: 1, nextBatsmanIndex: 2, bowlerIndex: 0 };
}

export function parseEngineState(raw: unknown): EngineState {
  const base = defaultEngineState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
  return {
    strikerIndex: num(r.strikerIndex, base.strikerIndex),
    nonStrikerIndex: num(r.nonStrikerIndex, base.nonStrikerIndex),
    nextBatsmanIndex: num(r.nextBatsmanIndex, base.nextBatsmanIndex),
    bowlerIndex: num(r.bowlerIndex, base.bowlerIndex),
  };
}

export interface ScoreBall {
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batsman: string;
  bowler: string;
  batsmanRuns: number;
  extras: number;
  extraType: string;
  totalRuns: number;
  wicket: boolean;
  wicketType: string | null;
  commentary?: string;
  createdAt?: Date | string;
}

export interface BatsmanStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string | null;
}

export interface BowlerStats {
  name: string;
  balls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
}

export interface Partnership {
  runs: number;
  balls: number;
  batsmen: string[];
}

export interface RecentBall {
  seq: number;
  over: number;
  ball: number;
  label: string;
  totalRuns: number;
  wicket: boolean;
  extraType: string;
  batsman: string;
  bowler: string;
}

export interface InningsSummaryStats {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: { total: number; wides: number; noBalls: number; byes: number; legByes: number };
  batsmen: BatsmanStats[];
  bowlers: BowlerStats[];
  partnership: Partnership;
  lastWicket: { batsman: string; runs: number; over: string; bowler: string; wicketType: string } | null;
  recentBalls: RecentBall[];
  fallOfWickets: string[];
  yetToBat: string[];
}

export interface MatchScorecard extends InningsSummaryStats {
  matchId?: string;
  status?: string;
  currentInnings: number;
  firstInningsRuns: number | null;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  requiredRunRate: number;
  striker: string | null;
  nonStriker: string | null;
  currentBowler: string | null;
  teams: { teamA: string; teamB: string; battingTeam: string; bowlingTeam: string };
  inningsList: Array<{ innings: number; battingTeam: string; totalRuns: number; wickets: number; overs: string }>;
}

function r2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function buildInningsScorecard(
  innings: number,
  balls: ScoreBall[],
  battingTeam: string,
  bowlingTeam: string,
  state: EngineState,
  isCurrentInnings: boolean,
): InningsSummaryStats {
  const squad = squadFor(battingTeam);
  const bowlersSquad = squadFor(bowlingTeam);
  const inningsBalls = balls.filter((b) => b.innings === innings).sort((a, b) => a.seq - b.seq);

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const batMap = new Map<string, BatsmanStats>();
  const bowlMap = new Map<string, BowlerStats>();
  const order: string[] = [];
  const fallOfWickets: string[] = [];
  let lastWicket: InningsSummaryStats['lastWicket'] = null;

  const ensureBatsman = (name: string) => {
    if (!batMap.has(name)) {
      batMap.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: false, dismissal: null });
      order.push(name);
    }
    return batMap.get(name)!;
  };
  const ensureBowler = (name: string) => {
    if (!bowlMap.has(name)) {
      bowlMap.set(name, { name, balls: 0, overs: '0.0', runsConceded: 0, wickets: 0, economy: 0, wides: 0, noBalls: 0 });
    }
    return bowlMap.get(name)!;
  };

  for (const b of inningsBalls) {
    totalRuns += b.totalRuns;
    if (b.wicket) wickets += 1;
    const legal = b.extraType !== 'wide' && b.extraType !== 'noball';
    if (legal) legalBalls += 1;

    const bat = ensureBatsman(b.batsman);
    const bowl = ensureBowler(b.bowler);

    if (b.extraType === 'wide') extras.wides += b.extras;
    else if (b.extraType === 'noball') extras.noBalls += b.extras;
    else if (b.extraType === 'bye') extras.byes += b.extras;
    else if (b.extraType === 'legbye') extras.legByes += b.extras;

    if (b.extraType !== 'wide') bat.balls += 1;
    if (b.extraType === 'none' || b.extraType === 'noball') {
      bat.runs += b.batsmanRuns;
      if (b.batsmanRuns === 4) bat.fours += 1;
      if (b.batsmanRuns === 6) bat.sixes += 1;
    }
    if (b.wicket) {
      bat.out = true;
      bat.dismissal = b.wicketType ?? 'out';
    }

    if (legal) bowl.balls += 1;
    bowl.runsConceded += b.totalRuns - (b.extraType === 'bye' || b.extraType === 'legbye' ? b.extras : 0);
    if (b.extraType === 'wide') bowl.wides += b.extras;
    if (b.extraType === 'noball') bowl.noBalls += 1;
    if (b.wicket && legal && b.wicketType !== 'run out') bowl.wickets += 1;

    if (b.wicket) {
      fallOfWickets.push(`${totalRuns}-${wickets} (${b.batsman}, ${formatOvers(legalBalls)} ov)`);
      lastWicket = {
        batsman: b.batsman,
        runs: bat.runs,
        over: formatOvers(legalBalls),
        bowler: b.bowler,
        wicketType: b.wicketType ?? 'out',
      };
    }
  }

  // Current batsmen always show up on the card, even before facing a ball.
  let striker: string | null = null;
  let nonStriker: string | null = null;
  let currentBowler: string | null = null;
  if (isCurrentInnings) {
    striker = squad[state.strikerIndex] ?? null;
    nonStriker = squad[state.nonStrikerIndex] ?? null;
    currentBowler = bowlersSquad[BOWLER_ORDER[state.bowlerIndex % BOWLER_ORDER.length]] ?? null;
    if (striker) ensureBatsman(striker);
    if (nonStriker) ensureBatsman(nonStriker);
  }

  const batsmen = order.map((name) => {
    const b = batMap.get(name)!;
    return { ...b, strikeRate: b.balls > 0 ? r2((b.runs / b.balls) * 100) : 0 };
  });
  const bowlers = Array.from(bowlMap.values())
    .map((b) => ({ ...b, overs: formatOvers(b.balls), economy: b.balls > 0 ? r2(b.runsConceded / (b.balls / 6)) : 0 }))
    .sort((a, b) => b.balls - a.balls);

  // Partnership: runs and balls since the last wicket.
  let pRuns = 0;
  let pBalls = 0;
  const pBatsmen = new Set<string>();
  for (let i = inningsBalls.length - 1; i >= 0; i--) {
    const b = inningsBalls[i];
    if (b.wicket) break;
    pRuns += b.totalRuns;
    if (b.extraType !== 'wide' && b.extraType !== 'noball') pBalls += 1;
    pBatsmen.add(b.batsman);
  }
  if (striker) pBatsmen.add(striker);
  if (nonStriker) pBatsmen.add(nonStriker);

  const yetToBat = isCurrentInnings
    ? squad.filter((name) => !batMap.has(name))
    : [];

  const recentBalls: RecentBall[] = inningsBalls.slice(-12).map((b) => ({
    seq: b.seq,
    over: b.over,
    ball: b.ball,
    label: deliveryLabel({
      batsmanRuns: b.batsmanRuns,
      extras: b.extras,
      extraType: b.extraType as ExtraType,
      wicket: b.wicket,
    }),
    totalRuns: b.totalRuns,
    wicket: b.wicket,
    extraType: b.extraType,
    batsman: b.batsman,
    bowler: b.bowler,
  }));

  return {
    innings,
    battingTeam,
    bowlingTeam,
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: runRate(totalRuns, legalBalls),
    extras: { total: extras.wides + extras.noBalls + extras.byes + extras.legByes, ...extras },
    batsmen,
    bowlers,
    partnership: { runs: pRuns, balls: pBalls, batsmen: Array.from(pBatsmen) },
    lastWicket,
    recentBalls,
    fallOfWickets,
    yetToBat,
  };
}

export interface MatchLike {
  id?: string;
  teamA: string;
  teamB: string;
  status?: string;
  currentInnings: number;
  totalRuns: number;
  legalBalls: number;
  firstInningsRuns: number | null;
  target: number | null;
  oversPerInnings: number;
  maxWickets: number;
  engineState: unknown;
}

/**
 * Full scorecard for the current innings plus a compact list of all innings.
 * `balls` must contain all deliveries of the current match cycle.
 */
export function buildMatchScorecard(match: MatchLike, balls: ScoreBall[]): MatchScorecard {
  const state = parseEngineState(match.engineState);
  const inningsNo = match.currentInnings >= 1 ? match.currentInnings : 1;
  const innings1Batting = match.teamA;
  const innings2Batting = match.teamB;
  const battingTeam = inningsNo === 1 ? innings1Batting : innings2Batting;
  const bowlingTeam = inningsNo === 1 ? innings2Batting : innings1Batting;

  const current = buildInningsScorecard(inningsNo, balls, battingTeam, bowlingTeam, state, true);
  const first = balls.some((b) => b.innings === 1)
    ? buildInningsScorecard(1, balls, innings1Batting, innings2Batting, state, false)
    : null;
  const second = balls.some((b) => b.innings === 2)
    ? buildInningsScorecard(2, balls, innings2Batting, innings1Batting, state, inningsNo === 2)
    : null;

  const inningsList: MatchScorecard['inningsList'] = [];
  if (first) inningsList.push({ innings: 1, battingTeam: first.battingTeam, totalRuns: first.totalRuns, wickets: first.wickets, overs: first.overs });
  if (second) inningsList.push({ innings: 2, battingTeam: second.battingTeam, totalRuns: second.totalRuns, wickets: second.wickets, overs: second.overs });

  const target = match.target ?? null;
  const ballsLeft = ballsRemaining(match.legalBalls, match.oversPerInnings);
  const runsNeeded = target != null && inningsNo === 2 ? Math.max(0, target - match.totalRuns) : null;

  return {
    ...current,
    matchId: match.id,
    status: match.status,
    currentInnings: inningsNo,
    firstInningsRuns: match.firstInningsRuns,
    target,
    runsNeeded,
    ballsRemaining: ballsLeft,
    requiredRunRate: runsNeeded != null ? requiredRunRate(runsNeeded, ballsLeft) : 0,
    striker: current.innings === inningsNo ? squadFor(battingTeam)[state.strikerIndex] ?? null : null,
    nonStriker: current.innings === inningsNo ? squadFor(battingTeam)[state.nonStrikerIndex] ?? null : null,
    currentBowler: squadFor(bowlingTeam)[BOWLER_ORDER[state.bowlerIndex % BOWLER_ORDER.length]] ?? null,
    teams: { teamA: match.teamA, teamB: match.teamB, battingTeam, bowlingTeam },
    inningsList,
  };
}

export function computeResultText(
  teamA: string,
  teamB: string,
  outcome: { chasingRuns: number; chasingWickets: number; target: number; maxWickets: number },
): string {
  const { chasingRuns, chasingWickets, target, maxWickets } = outcome;
  if (chasingRuns >= target) {
    return `${teamB} won by ${Math.max(0, maxWickets - chasingWickets)} wickets`;
  }
  if (chasingRuns === target - 1) return 'Match tied';
  return `${teamA} won by ${target - 1 - chasingRuns} runs`;
}
