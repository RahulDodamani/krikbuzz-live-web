export interface UserDto {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface AuthResponse {
  token: string;
  user: UserDto;
}

export interface MatchSummary {
  id: string;
  teamA: string;
  teamB: string;
  status: string;
  currentInnings: number;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  lastSeq: number;
}

export interface Ball {
  seq: number;
  matchId: string;
  innings: number;
  overNumber: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runsScored: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: string | null;
  commentary?: string | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface AskResponse {
  answer: string;
  groundedStats: Record<string, unknown>;
}
