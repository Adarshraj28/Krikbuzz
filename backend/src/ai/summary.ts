import { buildInningsScorecard, type ScoreBall } from '../cricket/scorecard';
import { isGrounded } from './grounding';
import { tryGenerate } from './provider';

export interface SummaryFacts {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  runRate: number;
  topBatter: { name: string; runs: number; balls: number } | null;
  bestBowler: { name: string; wickets: number; runsConceded: number; balls: number } | null;
  fours: number;
  sixes: number;
  result: string | null;
}

export interface InningsSummaryOutput {
  summary: string;
  highlights: string[];
  source: 'ai' | 'fallback';
}

export function buildSummaryFacts(
  match: { teamA: string; teamB: string; oversPerInnings: number; maxWickets: number; resultText?: string | null },
  innings: number,
  balls: ScoreBall[],
  resultText?: string | null,
): SummaryFacts {
  const battingTeam = innings === 1 ? match.teamA : match.teamB;
  const bowlingTeam = innings === 1 ? match.teamB : match.teamA;
  const card = buildInningsScorecard(innings, balls, battingTeam, bowlingTeam, { strikerIndex: 0, nonStrikerIndex: 1, nextBatsmanIndex: 2, bowlerIndex: 0 }, false);

  const topBatter = [...card.batsmen].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
  const bestBowler = [...card.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] ?? null;
  const fours = card.batsmen.reduce((s, b) => s + b.fours, 0);
  const sixes = card.batsmen.reduce((s, b) => s + b.sixes, 0);

  return {
    innings,
    battingTeam,
    bowlingTeam,
    totalRuns: card.totalRuns,
    wickets: card.wickets,
    overs: card.overs,
    runRate: card.runRate,
    topBatter: topBatter ? { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls } : null,
    bestBowler: bestBowler ? { name: bestBowler.name, wickets: bestBowler.wickets, runsConceded: bestBowler.runsConceded, balls: bestBowler.balls } : null,
    fours,
    sixes,
    result: resultText ?? null,
  };
}

export function buildFallbackSummary(facts: SummaryFacts): InningsSummaryOutput {
  const parts: string[] = [];
  parts.push(`${facts.battingTeam} scored ${facts.totalRuns}/${facts.wickets} in ${facts.overs} overs against ${facts.bowlingTeam} at a run rate of ${facts.runRate}.`);
  if (facts.topBatter) parts.push(`${facts.topBatter.name} top-scored with ${facts.topBatter.runs} from ${facts.topBatter.balls} balls.`);
  if (facts.bestBowler) parts.push(`${facts.bestBowler.name} led the bowling with ${facts.bestBowler.wickets} wicket${facts.bestBowler.wickets === 1 ? '' : 's'} for ${facts.bestBowler.runsConceded} runs.`);
  if (facts.result) parts.push(`${facts.result}.`);

  const highlights: string[] = [];
  if (facts.topBatter) highlights.push(`${facts.topBatter.name} top-scored for ${facts.battingTeam} with ${facts.topBatter.runs} runs off ${facts.topBatter.balls} balls.`);
  if (facts.bestBowler) highlights.push(`${facts.bestBowler.name} took ${facts.bestBowler.wickets} wicket${facts.bestBowler.wickets === 1 ? '' : 's'} for ${facts.bestBowler.runsConceded} runs in ${facts.bestBowler.balls} balls.`);
  highlights.push(`${facts.battingTeam} hit ${facts.fours} fours and ${facts.sixes} sixes, finishing on ${facts.totalRuns}/${facts.wickets} in ${facts.overs} overs.`);
  if (facts.result) highlights[2] = `${facts.result}.`;

  return { summary: parts.join(' '), highlights: highlights.slice(0, 3), source: 'fallback' };
}

/** AI-refined innings summary. Validated against the verified facts; falls back safely. */
export async function generateInningsSummary(facts: SummaryFacts): Promise<InningsSummaryOutput> {
  const fallback = buildFallbackSummary(facts);
  const raw = await tryGenerate({
    system:
      'You are a cricket match analyst. Using ONLY the FACTS JSON, write an innings summary and exactly three highlights. Never invent statistics or events. Reply with JSON only: {"summary": "...", "highlights": ["...", "...", "..."]}.',
    prompt: `FACTS: ${JSON.stringify(facts)}`,
    maxTokens: 260,
    temperature: 0.4,
  });
  if (!raw) return fallback;
  try {
    const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as { summary?: unknown; highlights?: unknown };
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
    const highlights = Array.isArray(parsed.highlights)
      ? parsed.highlights.filter((h): h is string => typeof h === 'string' && h.trim().length > 0).map((h) => h.trim()).slice(0, 3)
      : [];
    if (summary.length < 20 || summary.length > 600 || highlights.length !== 3) return fallback;
    const allowed = JSON.stringify(facts) + JSON.stringify(fallback) + `${facts.totalRuns} ${facts.wickets} ${facts.overs}`;
    if (!isGrounded(summary, allowed) || !highlights.every((h) => isGrounded(h, allowed))) return fallback;
    return { summary, highlights, source: 'ai' };
  } catch {
    return fallback;
  }
}
