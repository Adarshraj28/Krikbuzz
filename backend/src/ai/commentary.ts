import { formatOvers, type ExtraType } from '../cricket/engine';
import { isGrounded, sanitizeLine } from './grounding';
import { tryGenerate } from './provider';

export interface CommentaryInput {
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batsman: string;
  bowler: string;
  batsmanRuns: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  wicket: boolean;
  wicketType?: string | null;
  scoreAfter: { totalRuns: number; wickets: number; legalBalls: number };
  battingTeam: string;
  bowlingTeam: string;
  target?: number | null;
}

function pick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(seed) % arr.length];
}

/** Deterministic commentary used immediately and whenever AI is unavailable. */
export function buildFallbackCommentary(input: CommentaryInput): string {
  const { batsman, bowler, totalRuns, wicket, wicketType, extraType, extras, scoreAfter } = input;
  const score = `${scoreAfter.totalRuns}/${scoreAfter.wickets}`;
  const seed = input.seq * 31 + input.over * 7 + input.ball;

  if (wicket) {
    const ways = ['is out', 'has to go', 'is dismissed'];
    const type = wicketType ? ` (${wicketType})` : '';
    return `${bowler} to ${batsman}, OUT${type}! ${batsman} ${pick(ways, seed)} and ${input.battingTeam} are ${score}.`;
  }
  switch (extraType) {
    case 'wide':
      return `${bowler} sprays it down the leg side, wide called${extras > 1 ? `, ${extras} runs` : ''}. ${input.battingTeam} ${score}.`;
    case 'noball':
      return `No-ball from ${bowler}${input.batsmanRuns > 0 ? ` and ${batsman} helps himself to ${input.batsmanRuns}` : ''}. ${input.battingTeam} ${score}.`;
    case 'bye':
      return `${bowler} to ${batsman}, ${extras} ${extras > 1 ? 'byes' : 'bye'} taken. ${input.battingTeam} ${score}.`;
    case 'legbye':
      return `${bowler} to ${batsman}, ${extras} ${extras > 1 ? 'leg-byes' : 'leg-bye'} off the pad. ${input.battingTeam} ${score}.`;
    default:
      break;
  }
  if (totalRuns === 0) {
    return `${bowler} to ${batsman}, ${pick(['dot ball', 'no run', 'defended solidly', 'beaten outside off'], seed)}. ${input.battingTeam} ${score}.`;
  }
  if (input.batsmanRuns === 4) {
    return `${bowler} to ${batsman}, FOUR! ${pick(['cracked through the covers', 'driven past mid-off', 'glanced fine', 'cut hard past point'], seed)}. ${input.battingTeam} ${score}.`;
  }
  if (input.batsmanRuns === 6) {
    return `${bowler} to ${batsman}, SIX! ${pick(['launched over long-on', 'slog-swept into the stands', 'smashed over extra cover', 'picked up over square leg'], seed)}. ${input.battingTeam} ${score}.`;
  }
  if (input.batsmanRuns > 0) {
    return `${bowler} to ${batsman}, ${input.batsmanRuns} run${input.batsmanRuns > 1 ? 's' : ''} ${pick(['worked into the gap', 'pushed to deep cover', 'tucked off the pads', 'punched down the ground'], seed)}. ${input.battingTeam} ${score}.`;
  }
  return `${bowler} to ${batsman}, ${extras} extra${extras > 1 ? 's' : ''}. ${input.battingTeam} ${score}.`;
}

function factsText(input: CommentaryInput): string {
  return JSON.stringify({
    battingTeam: input.battingTeam,
    bowlingTeam: input.bowlingTeam,
    innings: input.innings,
    over: input.over,
    ballInOver: input.ball,
    bowler: input.bowler,
    batsman: input.batsman,
    runsOffBat: input.batsmanRuns,
    extras: input.extras,
    extraType: input.extraType,
    runsThisBall: input.totalRuns,
    wicket: input.wicket,
    wicketType: input.wicketType ?? null,
    scoreAfter: `${input.scoreAfter.totalRuns}/${input.scoreAfter.wickets}`,
    oversAfter: formatOvers(input.scoreAfter.legalBalls),
  });
}

/**
 * AI commentary. Returns verified text (AI when available and grounded, otherwise
 * the deterministic fallback). Never throws.
 */
export async function generateAiCommentary(input: CommentaryInput): Promise<{ commentary: string; source: 'ai' | 'fallback' }> {
  const fallback = buildFallbackCommentary(input);
  const facts = factsText(input);
  const raw = await tryGenerate({
    system:
      'You are a live cricket radio commentator. Write ONE short, energetic commentary line (max 22 words) for the delivery using ONLY the facts provided. Do not invent any statistics, players, or events. Do not use numbers that are not in the facts.',
    prompt: `FACTS: ${facts}\nWrite the commentary line for this delivery.`,
    maxTokens: 70,
    temperature: 0.7,
  });
  if (!raw) return { commentary: fallback, source: 'fallback' };
  const line = sanitizeLine(raw, 220);
  if (line.length < 8 || !isGrounded(line, `${facts} ${fallback}`)) {
    return { commentary: fallback, source: 'fallback' };
  }
  return { commentary: line, source: 'ai' };
}
