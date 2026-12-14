export type MatchOutcome = "W" | "D" | "L";
export type PredictionValue = MatchOutcome | null;

export interface MatchData {
  fixtureId: number;
  gameNumber: number;
  event: number | null;
  kickoffTime: string | null;
  opponentId: number;
  opponentShort: string;
  opponentName: string;
  isHome: boolean;
  finished: boolean;
  goalsFor: number | null;
  goalsAgainst: number | null;
  result: MatchOutcome | null;
  points: number | null;
  cumulativePoints: number | null;
}

export interface TeamData {
  id: number;
  code: number;
  slug: string;
  name: string;
  shortName: string;
  pillName: string;
  venue: string;
  primaryColor: string;
  homeTextColor: string;
  accentColor: string;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  matches: MatchData[];
}

export interface ThresholdPoint {
  mw: number;
  points: number;
}

export interface SeasonData {
  season: string;
  source: string;
  updatedAt: string;
  historicalPointOfNoReturn: ThresholdPoint[];
  teams: TeamData[];
}

export type PredictionMap = Record<number, MatchOutcome>;

export interface TimelinePoint {
  gameNumber: number;
  match: MatchData;
  prediction: PredictionValue;
  pointsDelta: number;
  cumulativePoints: number;
  threshold: number | null;
  margin: number | null;
  isAtOrBelowLine: boolean;
}

export interface ProjectionAnalysis {
  timeline: TimelinePoint[];
  thresholdByMw: Map<number, number>;
  playedCount: number;
  remainingCount: number;
  currentPoints: number;
  currentThreshold: number | null;
  currentMargin: number | null;
  predictedWins: number;
  predictedDraws: number;
  predictedLosses: number;
  predictedCount: number;
  predictedPointsGained: number;
  finalPoints: number;
  finalThreshold: number;
  finalMargin: number;
  maxPoints: number;
  /** First MW (among remaining games) where projected points hit or drop below historical line */
  firstProjectedCrossing: TimelinePoint | null;
  /** First MW (among completed games) where actual points hit or dropped below historical line */
  firstActualCrossing: TimelinePoint | null;
  /** All remaining MWs where projected points are at or below the historical line */
  dangerMatches: TimelinePoint[];
  /** True if the team already has >= 34 pts (strictly above MW 38 line of 33) */
  alreadyClearedSeasonLine: boolean;
  /** True if projected trajectory stays strictly above the historical line for every remaining MW */
  clearsAllThresholds: boolean;
  /** Minimum points still needed to end above 33 pts (i.e. reach 34 pts) */
  pointsNeededFor34: number;
}
