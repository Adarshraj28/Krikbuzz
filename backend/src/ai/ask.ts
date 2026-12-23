import { loadMatchContext } from '../matches/context';
import {
  buildInningsScorecard,
  type InningsSummaryStats,
  type MatchLike,
  type MatchScorecard,
  type ScoreBall,
} from '../cricket/scorecard';
import { formatOvers, round2 } from '../cricket/engine';
import { squadFor } from '../cricket/teams';
import { tryGenerate } from './provider';
import { isGrounded, sanitizeLine } from './grounding';

export const REFUSAL = 'The match data does not contain the answer to that question.';

interface AggBatter {
  name: string;
  team: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  innings: number;
  out: boolean;
  batted: boolean;
}

interface AggBowler {
  name: string;
  team: string;
  wickets: number;
  runsConceded: number;
  balls: number;
  innings: number;
}

interface AskContext {
  match: NonNullable<Awaited<ReturnType<typeof loadMatchContext>>>['match'];
  balls: ScoreBall[];
  card: MatchScorecard;
  inningsCards: InningsSummaryStats[];
  batters: Map<string, AggBatter>;
  bowlers: Map<string, AggBowler>;
  summaries: Array<{ innings: number; summary: string; highlights: string[] }>;
  q: string;
  question: string;
}

function normQuestion(q: string): string {
  return ` ${q.toLowerCase().replace(/[^a-z0-9.\s]/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

function findPlayer(q: string, teamA: string, teamB: string): { name: string; team: string } | null {
  for (const team of [teamA, teamB]) {
    for (const name of squadFor(team)) {
      const full = name.toLowerCase();
      const last = full.split(' ').slice(-1)[0];
      if (q.includes(` ${full} `) || new RegExp(`\\b${last}\\b`).test(q)) return { name, team };
    }
  }
  return null;
}

function buildContext(
  ctx: NonNullable<Awaited<ReturnType<typeof loadMatchContext>>>,
  question: string,
): AskContext {
  const { match, balls } = ctx;
  const inningsCards: InningsSummaryStats[] = [];
  const batters = new Map<string, AggBatter>();
  const bowlers = new Map<string, AggBowler>();

  for (const innings of [1, 2]) {
    if (!balls.some((b) => b.innings === innings)) continue;
    const battingTeam = innings === 1 ? match.teamA : match.teamB;
    const bowlingTeam = innings === 1 ? match.teamB : match.teamA;
    const card = buildInningsScorecard(
      innings,
      balls,
      battingTeam,
      bowlingTeam,
      { strikerIndex: 0, nonStrikerIndex: 1, nextBatsmanIndex: 2, bowlerIndex: 0 },
      false,
    );
    inningsCards.push(card);
    for (const b of card.batsmen) {
      const existing = batters.get(b.name);
      if (existing) {
        existing.runs += b.runs;
        existing.balls += b.balls;
        existing.fours += b.fours;
        existing.sixes += b.sixes;
        existing.out = b.out;
        existing.innings = innings;
        existing.batted = existing.batted || b.balls > 0 || b.runs > 0;
      } else {
        batters.set(b.name, {
          name: b.name,
          team: battingTeam,
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          innings,
          out: b.out,
          batted: b.balls > 0 || b.runs > 0,
        });
      }
    }
    for (const b of card.bowlers) {
      const existing = bowlers.get(b.name);
      if (existing) {
        existing.wickets += b.wickets;
        existing.runsConceded += b.runsConceded;
        existing.balls += b.balls;
        existing.innings = innings;
      } else {
        bowlers.set(b.name, { name: b.name, team: bowlingTeam, wickets: b.wickets, runsConceded: b.runsConceded, balls: b.balls, innings });
      }
    }
  }

  return {
    match,
    balls,
    card: ctx.scorecard,
    inningsCards,
    batters,
    bowlers,
    summaries: ctx.summaries,
    q: normQuestion(question),
    question,
  };
}

function hasCurrentInningsBalls(c: AskContext): boolean {
  return c.balls.some((b) => b.innings === c.card.currentInnings);
}

function notOutSuffix(c: AskContext, name: string): string {
  if (c.match.status !== 'LIVE') return '';
  if (name === c.card.striker || name === c.card.nonStriker) return ' and is not out';
  return '';
}

function describeScore(c: AskContext): string {
  const card = c.card;
  let text = `${card.battingTeam} are ${card.totalRuns}/${card.wickets} in ${card.overs} overs against ${card.bowlingTeam} at a run rate of ${card.runRate}.`;
  if (c.match.status === 'COMPLETED' && c.match.resultText) {
    text += ` ${c.match.resultText}.`;
  } else if (card.target != null && card.runsNeeded != null) {
    text += ` ${card.battingTeam} need ${card.runsNeeded} runs from ${card.ballsRemaining} balls to win (target ${card.target}).`;
  }
  return text;
}

function answerTopScorer(c: AskContext): string | null {
  const batted = [...c.batters.values()].filter((b) => b.batted);
  if (batted.length === 0) return null;
  const top = batted.sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  return `${top.name} (${top.team}) is the top scorer with ${top.runs} run${top.runs === 1 ? '' : 's'} from ${top.balls} balls${notOutSuffix(c, top.name)}.`;
}

function answerTopWicketTaker(c: AskContext): string | null {
  const bowled = [...c.bowlers.values()].filter((b) => b.balls > 0);
  if (bowled.length === 0) return null;
  const top = bowled.sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  if (top.wickets === 0) {
    return `No bowler has taken a wicket yet. ${top.name} (${top.team}) has been the most economical with ${top.runsConceded} runs conceded from ${formatOvers(top.balls)} overs.`;
  }
  return `${top.name} (${top.team}) has taken the most wickets: ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runsConceded} runs from ${formatOvers(top.balls)} overs.`;
}

function answerBatterRuns(c: AskContext): string | null {
  const player = findPlayer(c.q, c.match.teamA, c.match.teamB);
  let name: string | null = null;
  if (player) name = player.name;
  else if (/current (batsman|batter|batting|striker)|on strike|striker/.test(c.q)) name = c.card.striker;
  else if (/non.?striker/.test(c.q)) name = c.card.nonStriker;
  if (!name) return null;

  const agg = c.batters.get(name);
  if (!agg || !agg.batted) {
    const battingNow = name === c.card.striker || name === c.card.nonStriker;
    if (battingNow) {
      return `${name} is batting on ${0} runs from ${0} balls.`;
    }
    if (c.inningsCards.some((card) => card.yetToBat.includes(name))) {
      return `${name} has not batted yet in this innings.`;
    }
    return null;
  }
  const sr = agg.balls > 0 ? round2((agg.runs / agg.balls) * 100) : 0;
  return `${name} (${agg.team}) has ${agg.runs} run${agg.runs === 1 ? '' : 's'} from ${agg.balls} balls at a strike rate of ${sr}${notOutSuffix(c, name)}.`;
}

function answerWicketsFallen(c: AskContext): string | null {
  if (!hasCurrentInningsBalls(c)) return null;
  return `${c.card.wickets} wicket${c.card.wickets === 1 ? '' : 's'} have fallen. ${c.card.battingTeam} are ${c.card.totalRuns}/${c.card.wickets} in ${c.card.overs} overs.`;
}

function answerRunRate(c: AskContext): string | null {
  if (!hasCurrentInningsBalls(c)) return null;
  if (/required|needed/.test(c.q)) {
    if (c.card.target == null || c.card.runsNeeded == null) return null;
    return `${c.card.battingTeam} need ${c.card.runsNeeded} runs from ${c.card.ballsRemaining} balls, a required run rate of ${c.card.requiredRunRate} per over.`;
  }
  let text = `${c.card.battingTeam}'s current run rate is ${c.card.runRate} (${c.card.totalRuns} runs from ${c.card.overs} overs).`;
  if (c.card.target != null && c.card.runsNeeded != null && c.match.status === 'LIVE') {
    text += ` The required run rate is ${c.card.requiredRunRate}.`;
  }
  return text;
}

function answerRunsNeeded(c: AskContext): string | null {
  if (c.card.target == null) {
    if (c.match.currentInnings === 1) return 'The match data does not contain a chase target yet because the second innings has not started.';
    return null;
  }
  if (c.match.status === 'COMPLETED') {
    return c.match.resultText ?? `${c.card.battingTeam} finished on ${c.card.totalRuns}/${c.card.wickets} chasing ${c.card.target}.`;
  }
  if (c.card.runsNeeded === 0) return `${c.card.battingTeam} have reached the target of ${c.card.target}.`;
  return `${c.card.battingTeam} need ${c.card.runsNeeded} runs to win from ${c.card.ballsRemaining} balls. The target is ${c.card.target}.`;
}

function answerCurrentBatsmen(c: AskContext): string | null {
  if (!c.card.striker) return null;
  const stat = (name: string | null) => {
    if (!name) return '';
    const b = c.batters.get(name);
    if (!b || !b.batted) return `${name} (0 runs from 0 balls)`;
    return `${name} (${b.runs} runs from ${b.balls} balls)`;
  };
  return `${stat(c.card.striker)} is on strike with ${stat(c.card.nonStriker)} at the other end.`;
}

function answerCurrentBowler(c: AskContext): string | null {
  const name = c.card.currentBowler;
  if (!name || !hasCurrentInningsBalls(c)) return null;
  const b = c.bowlers.get(name);
  return `${name} is bowling. Figures: ${b?.wickets ?? 0} wicket${(b?.wickets ?? 0) === 1 ? '' : 's'} for ${b?.runsConceded ?? 0} runs from ${formatOvers(b?.balls ?? 0)} overs.`;
}

function answerPartnership(c: AskContext): string | null {
  if (!hasCurrentInningsBalls(c)) return null;
  const p = c.card.partnership;
  if (p.runs === 0 && p.balls === 0) return `The current partnership is ${p.runs} runs from ${p.balls} balls.`;
  const names = p.batsmen.length > 0 ? ` (${p.batsmen.join(' and ')})` : '';
  return `${c.card.battingTeam} current partnership: ${p.runs} run${p.runs === 1 ? '' : 's'} from ${p.balls} balls${names}.`;
}

function answerBoundaries(c: AskContext): string | null {
  const player = findPlayer(c.q, c.match.teamA, c.match.teamB);
  if (player) {
    const b = c.batters.get(player.name);
    if (!b || !b.batted) return `${player.name} has not batted yet.`;
    return `${player.name} has hit ${b.fours} four${b.fours === 1 ? '' : 's'} and ${b.sixes} six${b.sixes === 1 ? '' : 'es'} in this match.`;
  }
  if (!hasCurrentInningsBalls(c)) return null;
  const card = c.card;
  const fours = card.batsmen.reduce((s, b) => s + b.fours, 0);
  const sixes = card.batsmen.reduce((s, b) => s + b.sixes, 0);
  return `${card.battingTeam} have hit ${fours} four${fours === 1 ? '' : 's'} and ${sixes} six${sixes === 1 ? '' : 'es'} in this innings.`;
}

function answerExtras(c: AskContext): string | null {
  if (!hasCurrentInningsBalls(c)) return null;
  const e = c.card.extras;
  return `${c.card.bowlingTeam} have conceded ${e.total} extras in this innings: ${e.wides} wides, ${e.noBalls} no-balls, ${e.byes} byes and ${e.legByes} leg-byes.`;
}

function answerSummary(c: AskContext): string | null {
  if (c.summaries.length === 0) return null;
  const s = c.summaries[c.summaries.length - 1];
  const hl = s.highlights.map((h, i) => `${i + 1}) ${h}`).join(' ');
  return `Innings ${s.innings} summary: ${s.summary} Highlights: ${hl}`;
}

function answerLastBall(c: AskContext): string | null {
  if (c.balls.length === 0) return null;
  const last = c.balls[c.balls.length - 1];
  return `Last delivery (over ${last.over}.${last.ball}, ${last.bowler} to ${last.batsman}): ${last.commentary || `${last.totalRuns} run${last.totalRuns === 1 ? '' : 's'}.`}`;
}

function answerResult(c: AskContext): string | null {
  if (c.match.status === 'COMPLETED') return `${c.match.resultText ?? 'The match is complete'}. ${describeScore(c)}`;
  if (c.match.currentInnings === 2 && c.card.target != null && c.card.runsNeeded != null) return describeScore(c);
  if (c.match.currentInnings === 1) return `${describeScore(c)} The first innings is in progress.`;
  return describeScore(c);
}

function answerPlayerInfo(c: AskContext): string | null {
  const player = findPlayer(c.q, c.match.teamA, c.match.teamB);
  if (!player) return null;
  const bat = c.batters.get(player.name);
  const bowl = c.bowlers.get(player.name);
  if ((!bat || !bat.batted) && (!bowl || bowl.balls === 0)) return null;
  const parts: string[] = [];
  if (bat && bat.batted) parts.push(`${bat.runs} runs from ${bat.balls} balls`);
  if (bowl && bowl.balls > 0) parts.push(`bowling figures of ${bowl.wickets}/${bowl.runsConceded} from ${formatOvers(bowl.balls)} overs`);
  return `${player.name} (${player.team}): ${parts.join('; ')}.`;
}

// Order matters: the first handler that returns an answer wins.
const HANDLERS: Array<{ intent: string; test: (q: string) => boolean; answer: (c: AskContext) => string | null }> = [
  { intent: 'top_scorer', test: (q) => /top scorer|highest scorer|most runs|leading run|top run|best batsman|best batter/.test(q), answer: answerTopScorer },
  { intent: 'top_wicket_taker', test: (q) => /most wickets|top wicket|highest wicket|best bowler|leading wicket/.test(q), answer: answerTopWicketTaker },
  { intent: 'partnership', test: (q) => /partnership|p stand/.test(q), answer: answerPartnership },
  { intent: 'runs_needed', test: (q) => /runs (are )?needed|how many runs .*(need|to win)|to win|^ what is the target| chase/.test(q), answer: answerRunsNeeded },
  { intent: 'run_rate', test: (q) => /run rate|scoring rate| rrr |required rate|\brr\b/.test(q), answer: answerRunRate },
  { intent: 'wickets_fallen', test: (q) => /how many wickets|wickets (have )?fallen|wickets lost|wickets down|how many .* out/.test(q), answer: answerWicketsFallen },
  { intent: 'boundaries', test: (q) => /how many fours|how many sixes|boundar|maximums/.test(q), answer: answerBoundaries },
  { intent: 'extras', test: (q) => /extras|wides|no.?balls/.test(q), answer: answerExtras },
  { intent: 'innings_summary', test: (q) => /summary|summarise|summarize|highlight/.test(q), answer: answerSummary },
  { intent: 'last_ball', test: (q) => /last ball|previous ball|latest ball|last delivery|what happened/.test(q), answer: answerLastBall },
  {
    intent: 'batter_runs',
    test: (q) => /how many runs|runs does|runs has|runs did|score of|how much .* score|batsman.*runs|striker.*runs|batter.*runs/.test(q),
    answer: answerBatterRuns,
  },
  { intent: 'current_batsmen', test: (q) => /who is batting|who.*on strike|who.*at the crease|current batsman|current batter|striker/.test(q), answer: answerCurrentBatsmen },
  { intent: 'current_bowler', test: (q) => /who is bowling|current bowler|which bowler/.test(q), answer: answerCurrentBowler },
  { intent: 'result', test: (q) => /who won|who is winning|match result|result|match situation/.test(q), answer: answerResult },
  { intent: 'current_score', test: (q) => /score|current total|how are .* doing/.test(q), answer: (c) => (hasCurrentInningsBalls(c) ? describeScore(c) : null) },
];

function findPlayerEverywhere(c: AskContext): string | null {
  const candidate = findPlayer(c.q, c.match.teamA, c.match.teamB);
  if (!candidate) return null;
  return `${candidate.name} plays for ${candidate.team} in this match.`;
}

export interface AskResult {
  answer: string;
  intent: string;
  source: 'database' | 'ai';
  grounded: boolean;
}

/**
 * Ask the Match. Every statistic is computed from stored deliveries first. The LLM,
 * when configured, may only rephrase the verified answer and is rejected if it
 * introduces any number that is not in the verified facts.
 */
export async function askMatch(matchId: string, question: string): Promise<AskResult | null> {
  const raw = await loadMatchContext(matchId);
  if (!raw) return null;
  const c = buildContext(raw, question);

  // Questions about things outside this match's stored data are refused up front.
  const OUT_OF_SCOPE =
    /\b(world cup|ipl|asia cup|weather|forecast|age|age is|wife|girlfriend|net worth|birth|born|auction|salary|contract|messi|football|tennis|election|stock|bitcoin|previous match|last season|last year|history|record|records|will win|will be|tomorrow|yesterday|predict|prediction|next match)\b/;
  if (OUT_OF_SCOPE.test(c.q)) {
    return { answer: REFUSAL, intent: 'unsupported', source: 'database', grounded: true };
  }

  let intent = 'unsupported';
  let answer: string | null = null;
  for (const h of HANDLERS) {
    if (h.test(c.q)) {
      const a = h.answer(c);
      if (a) {
        intent = h.intent;
        answer = a;
        break;
      }
    }
  }
  if (!answer && /who is|who's|player|profile/.test(c.q)) {
    answer = findPlayerEverywhere(c);
    if (answer) intent = 'player_info';
  }
  if (!answer) {
    return { answer: REFUSAL, intent: 'unsupported', source: 'database', grounded: true };
  }

  const facts = {
    question,
    verifiedAnswer: answer,
    teams: [c.match.teamA, c.match.teamB],
    score: `${c.card.totalRuns}/${c.card.wickets}`,
    overs: c.card.overs,
    runRate: c.card.runRate,
    target: c.card.target,
    runsNeeded: c.card.runsNeeded,
    ballsRemaining: c.card.ballsRemaining,
    status: c.match.status,
  };
  const verifiedText = JSON.stringify(facts);

  const aiRaw = await tryGenerate({
    system:
      'You are the Ask the Match assistant for a live cricket match. Rephrase the VERIFIED ANSWER from the FACTS JSON into one or two clear sentences. Use ONLY facts in the JSON. Never invent numbers, players, or events. If the verified answer is unavailable, reply exactly: ' +
      REFUSAL,
    prompt: `FACTS: ${verifiedText}\nAnswer the question using only the verified answer.`,
    maxTokens: 100,
    temperature: 0.3,
  });

  if (aiRaw) {
    const candidate = sanitizeLine(aiRaw, 320);
    if (candidate.length >= 10 && isGrounded(candidate, `${verifiedText} ${answer}`)) {
      return { answer: candidate, intent, source: 'ai', grounded: true };
    }
  }
  return { answer, intent, source: 'database', grounded: true };
}
