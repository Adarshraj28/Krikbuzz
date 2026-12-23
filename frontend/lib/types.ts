export type Role = 'FAN' | 'ADMIN';
export type MatchStatus = 'UPCOMING' | 'LIVE' | 'COMPLETED';
export type Bucket = '0-5' | '6-10' | '11+';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface MatchSummary {
  id: string;
  name: string;
  teamA: string;
  teamB: string;
  status: MatchStatus;
  currentInnings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  cycle: number;
  lastSeq: number;
  firstInningsRuns: number | null;
  target: number | null;
  oversPerInnings: number;
  maxWickets: number;
  simulatorRunning: boolean;
  resultText: string | null;
  createdAt: string;
  updatedAt: string;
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

export interface RecentBallChip {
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

export interface InningsStats {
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
  partnership: { runs: number; balls: number; batsmen: string[] };
  lastWicket: { batsman: string; runs: number; over: string; bowler: string; wicketType: string } | null;
  recentBalls: RecentBallChip[];
  fallOfWickets: string[];
  yetToBat: string[];
}

export interface MatchScorecard extends InningsStats {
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

export interface BallItem {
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
  commentary: string;
  commentarySource?: string;
  createdAt: string;
  replayed?: boolean;
}

export interface InningsSummaryRow {
  id: string;
  innings: number;
  summary: string;
  highlights: string[];
  source: string;
  createdAt?: string;
}

export interface Prediction {
  id: string;
  userId: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: Bucket;
  points: number;
  scored: boolean;
  createdAt: string;
}

export interface PredictionWindow {
  innings: number;
  over: number | null;
  open: boolean;
  reason: string;
}

export interface MatchDetailResponse {
  match: MatchSummary;
  scorecard: MatchScorecard;
  summaries: InningsSummaryRow[];
  recentBalls: BallItem[];
  lastSeq: number;
  predictionWindow: PredictionWindow;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  exactPredictions: number;
  totalPredictions: number;
  scoredPredictions: number;
  accuracy: number;
}

export interface LeaderboardResponse {
  matchId: string;
  cycle: number;
  leaderboard: LeaderboardEntry[];
  global: LeaderboardEntry[];
  userRank: LeaderboardEntry | null;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  moderationStatus?: string;
  createdAt: string;
}

export interface LiveEvent {
  type: string;
  matchId: string;
  seq?: number;
  [key: string]: unknown;
}

export interface AdminHealth {
  status: string;
  db: string;
  dbLatencyMs: number | null;
  redis: string;
  ai: { provider: string; available: boolean; queue: { pending: number; active: number; processed: number; failed: number } };
  simulator: { running: boolean; leader: boolean; ownerId: string; matchId: string; intervalMs: number; lastTickAt: string | null; lastBallSeq: number | null; lastError: string | null };
  uptimeSec: number;
  counts: { users: number; matches: number; balls: number; predictions: number; chatMessages: number; rejectedMessages: number; summaries: number };
}
