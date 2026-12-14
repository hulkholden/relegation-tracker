import type {
  MatchOutcome,
  PredictionMap,
  ProjectionAnalysis,
  TeamData,
  ThresholdPoint,
  TimelinePoint,
} from "./types.ts";

export function outcomePoints(outcome: MatchOutcome | null | undefined): number {
  if (outcome === "W") return 3;
  if (outcome === "D") return 1;
  return 0;
}

export function cycleOutcome(
  current: MatchOutcome | null | undefined,
  reverse = false
): MatchOutcome | null {
  const order: Array<MatchOutcome | null> = [null, "W", "D", "L"];
  const idx = order.indexOf(current ?? null);
  const nextIdx = reverse
    ? (idx - 1 + order.length) % order.length
    : (idx + 1) % order.length;
  return order[nextIdx];
}

export function analyzeTeamProjection(
  team: TeamData,
  thresholds: ThresholdPoint[],
  predictions: PredictionMap
): ProjectionAnalysis {
  const thresholdByMw = new Map<number, number>(
    thresholds.map((t) => [t.mw, t.points])
  );

  let runningPoints = 0;
  let predictedWins = 0;
  let predictedDraws = 0;
  let predictedLosses = 0;
  let predictedPointsGained = 0;

  const timeline: TimelinePoint[] = team.matches.map((match) => {
    let prediction: MatchOutcome | null = null;
    let pointsDelta = 0;

    if (match.finished) {
      pointsDelta = match.points ?? 0;
      runningPoints = match.cumulativePoints ?? runningPoints + pointsDelta;
    } else {
      prediction = predictions[match.fixtureId] ?? null;
      pointsDelta = outcomePoints(prediction);
      runningPoints += pointsDelta;
      if (prediction === "W") predictedWins++;
      else if (prediction === "D") predictedDraws++;
      else if (prediction === "L") predictedLosses++;
      predictedPointsGained += pointsDelta;
    }

    const threshold = thresholdByMw.get(match.gameNumber) ?? null;
    const margin = threshold !== null ? runningPoints - threshold : null;
    const isAtOrBelowLine = threshold !== null && runningPoints <= threshold;

    return {
      gameNumber: match.gameNumber,
      match,
      prediction,
      pointsDelta,
      cumulativePoints: runningPoints,
      threshold,
      margin,
      isAtOrBelowLine,
    };
  });

  const playedCount = team.played;
  const remainingCount = team.matches.length - playedCount;
  const currentThreshold = thresholdByMw.get(playedCount) ?? null;
  const currentMargin =
    currentThreshold !== null ? team.points - currentThreshold : null;
  const finalThreshold = thresholdByMw.get(38) ?? 33;
  const finalPoints =
    timeline.length > 0 ? timeline[timeline.length - 1].cumulativePoints : team.points;
  const finalMargin = finalPoints - finalThreshold;

  const firstActualCrossing =
    timeline.find((pt) => pt.match.finished && pt.isAtOrBelowLine) ?? null;
  const dangerMatches = timeline.filter(
    (pt) => !pt.match.finished && pt.isAtOrBelowLine
  );
  const firstProjectedCrossing = dangerMatches[0] ?? null;

  const maxPoints = Math.max(
    finalPoints,
    team.points,
    finalThreshold,
    ...timeline.map((t) => t.cumulativePoints)
  );

  return {
    timeline,
    thresholdByMw,
    playedCount,
    remainingCount,
    currentPoints: team.points,
    currentThreshold,
    currentMargin,
    predictedWins,
    predictedDraws,
    predictedLosses,
    predictedCount: predictedWins + predictedDraws + predictedLosses,
    predictedPointsGained,
    finalPoints,
    finalThreshold,
    finalMargin,
    maxPoints,
    firstProjectedCrossing,
    firstActualCrossing,
    dangerMatches,
    alreadyClearedSeasonLine: team.points > finalThreshold,
    clearsAllThresholds: !firstProjectedCrossing && finalPoints > finalThreshold,
    pointsNeededFor34: Math.max(0, finalThreshold + 1 - team.points),
  };
}

export type ScenarioPreset =
  | "clear"
  | "home-w-away-l"
  | "home-w-away-d"
  | "current-pace"
  | "min-survive"
  | "all-w"
  | "all-d"
  | "all-l";

export function buildPresetPredictions(
  team: TeamData,
  thresholds: ThresholdPoint[],
  preset: ScenarioPreset
): PredictionMap {
  const remaining = team.matches.filter((m) => !m.finished);
  const map: PredictionMap = {};

  if (preset === "clear") {
    return map;
  }

  if (preset === "all-w" || preset === "all-d" || preset === "all-l") {
    const val: MatchOutcome =
      preset === "all-w" ? "W" : preset === "all-d" ? "D" : "L";
    for (const m of remaining) map[m.fixtureId] = val;
    return map;
  }

  if (preset === "home-w-away-l") {
    for (const m of remaining) map[m.fixtureId] = m.isHome ? "W" : "L";
    return map;
  }

  if (preset === "home-w-away-d") {
    for (const m of remaining) map[m.fixtureId] = m.isHome ? "W" : "D";
    return map;
  }

  if (preset === "current-pace") {
    const played = Math.max(1, team.played);
    const winRate = team.won / played;
    const drawRate = team.drawn / played;
    let targetW = Math.round(remaining.length * winRate);
    let targetD = Math.round(remaining.length * drawRate);
    if (targetW + targetD > remaining.length) {
      targetD = remaining.length - targetW;
    }

    // Spread wins and draws evenly across the remaining calendar (favoring home for wins)
    const indexed = remaining.map((m, i) => ({
      m,
      score: (m.isHome ? 1 : 0) + ((i * 7) % 11) / 100,
    }));
    const sortedForWins = [...indexed].sort((a, b) => b.score - a.score);
    const winIds = new Set(sortedForWins.slice(0, targetW).map((x) => x.m.fixtureId));
    const drawIds = new Set(
      sortedForWins.slice(targetW, targetW + targetD).map((x) => x.m.fixtureId)
    );

    for (const m of remaining) {
      if (winIds.has(m.fixtureId)) map[m.fixtureId] = "W";
      else if (drawIds.has(m.fixtureId)) map[m.fixtureId] = "D";
      else map[m.fixtureId] = "L";
    }
    return map;
  }

  if (preset === "min-survive") {
    // Greedily pick the lightest path (preferring home draws/wins) to stay strictly above every threshold
    const thresholdByMw = new Map(thresholds.map((t) => [t.mw, t.points]));
    for (const m of remaining) {
      map[m.fixtureId] = "L";
    }

    const upgradeNext = (upToIndex: number, minPointsNeeded: number): number => {
      // Collect indices [0..upToIndex] sorted by Home first, then earlier/later evenly
      const candidates: number[] = [];
      for (let i = 0; i <= upToIndex; i++) candidates.push(i);
      candidates.sort((a, b) => {
        const homeDiff = Number(remaining[b].isHome) - Number(remaining[a].isHome);
        if (homeDiff !== 0) return homeDiff;
        return b - a;
      });

      let gained = 0;
      // First pass: upgrade L -> W when >= 2 pts needed, or L -> D if only 1 pt needed
      for (const idx of candidates) {
        if (gained >= minPointsNeeded) break;
        const fId = remaining[idx].fixtureId;
        if (map[fId] === "L") {
          if (minPointsNeeded - gained === 1) {
            map[fId] = "D";
            gained += 1;
          } else {
            map[fId] = "W";
            gained += 3;
          }
        }
      }
      // Second pass: upgrade D -> W if still short
      for (const idx of candidates) {
        if (gained >= minPointsNeeded) break;
        const fId = remaining[idx].fixtureId;
        if (map[fId] === "D") {
          map[fId] = "W";
          gained += 2;
        }
      }
      return gained;
    };

    for (let i = 0; i < remaining.length; i++) {
      const targetThreshold = thresholdByMw.get(remaining[i].gameNumber);
      if (targetThreshold === undefined) continue;
      let running = team.points;
      for (let j = 0; j <= i; j++) {
        running += outcomePoints(map[remaining[j].fixtureId]);
      }
      if (running <= targetThreshold) {
        upgradeNext(i, targetThreshold + 1 - running);
      }
    }
    return map;
  }

  return map;
}

/**
 * Compact URL encoding of predictions for a team's remaining fixtures:
 * '-' = unset, 'W' = win, 'D' = draw, 'L' = loss
 */
export function encodePredictionsParam(
  team: TeamData,
  predictions: PredictionMap
): string {
  const remaining = team.matches.filter((m) => !m.finished);
  const chars = remaining.map((m) => predictions[m.fixtureId] ?? "-");
  if (chars.every((c) => c === "-")) return "";
  // Trim trailing dashes for tidier share URLs
  let end = chars.length;
  while (end > 0 && chars[end - 1] === "-") end--;
  return chars.slice(0, end).join("");
}

export function decodePredictionsParam(
  team: TeamData,
  encoded: string | null
): PredictionMap {
  const map: PredictionMap = {};
  if (!encoded) return map;
  const remaining = team.matches.filter((m) => !m.finished);
  const upper = encoded.toUpperCase();
  for (let i = 0; i < Math.min(upper.length, remaining.length); i++) {
    const ch = upper[i];
    if (ch === "W" || ch === "D" || ch === "L") {
      map[remaining[i].fixtureId] = ch;
    }
  }
  return map;
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return "TBD";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "TBD";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
  }).format(d);
}

export function formatFullDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}
