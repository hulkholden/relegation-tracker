#!/usr/bin/env bun
/**
 * Fetches live Premier League team, result, and fixture data from the public
 * Fantasy Premier League API and writes normalized JSON to src/data/season.json.
 *
 * Usage:
 *   bun run scripts/fetch-data.ts
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const FPL_BOOTSTRAP_URL = "https://fantasy.premierleague.com/api/bootstrap-static/";
const FPL_FIXTURES_URL = "https://fantasy.premierleague.com/api/fixtures/";

const HEADERS = {
  "User-Agent": "pl-relegation-tracker/1.0 (+https://github.com)",
  Accept: "application/json",
};

interface FplTeam {
  id: number;
  code: number;
  name: string;
  short_name: string;
}

interface FplEvent {
  id: number;
  name: string;
  deadline_time: string;
  finished: boolean;
  is_current: boolean;
  is_next: boolean;
}

interface FplFixture {
  id: number;
  code: number;
  event: number | null;
  finished: boolean;
  finished_provisional: boolean;
  kickoff_time: string | null;
  team_h: number;
  team_a: number;
  team_h_score: number | null;
  team_a_score: number | null;
}

interface ClubMeta {
  fullName: string;
  pillName: string;
  venue: string;
  primaryColor: string;
  homeTextColor: string;
  accentColor: string;
}

/**
 * Curated club metadata (official brand colors with AA contrast checked for home pills,
 * display names, and home venues). Falls back cleanly if a newly promoted club isn't listed.
 */
const CLUB_META: Record<string, ClubMeta> = {
  ARS: {
    fullName: "Arsenal",
    pillName: "Arsenal",
    venue: "Emirates Stadium",
    primaryColor: "#D71920",
    homeTextColor: "#FFFFFF",
    accentColor: "#9C0D12",
  },
  AVL: {
    fullName: "Aston Villa",
    pillName: "Aston Villa",
    venue: "Villa Park",
    primaryColor: "#670E36",
    homeTextColor: "#FFFFFF",
    accentColor: "#95BFE5",
  },
  BOU: {
    fullName: "AFC Bournemouth",
    pillName: "Bournemouth",
    venue: "Vitality Stadium",
    primaryColor: "#B50E12",
    homeTextColor: "#FFFFFF",
    accentColor: "#111827",
  },
  BRE: {
    fullName: "Brentford",
    pillName: "Brentford",
    venue: "Gtech Community Stadium",
    primaryColor: "#D20000",
    homeTextColor: "#FFFFFF",
    accentColor: "#1E293B",
  },
  BHA: {
    fullName: "Brighton & Hove Albion",
    pillName: "Brighton",
    venue: "Amex Stadium",
    primaryColor: "#0057B8",
    homeTextColor: "#FFFFFF",
    accentColor: "#003B7E",
  },
  BUR: {
    fullName: "Burnley",
    pillName: "Burnley",
    venue: "Turf Moor",
    primaryColor: "#6C1D45",
    homeTextColor: "#FFFFFF",
    accentColor: "#99D6EA",
  },
  CHE: {
    fullName: "Chelsea",
    pillName: "Chelsea",
    venue: "Stamford Bridge",
    primaryColor: "#034694",
    homeTextColor: "#FFFFFF",
    accentColor: "#022D61",
  },
  COV: {
    fullName: "Coventry City",
    pillName: "Coventry City",
    venue: "CBS Arena",
    primaryColor: "#0077B6",
    homeTextColor: "#FFFFFF",
    accentColor: "#023E8A",
  },
  CRY: {
    fullName: "Crystal Palace",
    pillName: "Crystal Palace",
    venue: "Selhurst Park",
    primaryColor: "#1B458F",
    homeTextColor: "#FFFFFF",
    accentColor: "#C4122E",
  },
  EVE: {
    fullName: "Everton",
    pillName: "Everton",
    venue: "Hill Dickinson Stadium",
    primaryColor: "#003399",
    homeTextColor: "#FFFFFF",
    accentColor: "#002266",
  },
  FUL: {
    fullName: "Fulham",
    pillName: "Fulham",
    venue: "Craven Cottage",
    primaryColor: "#1E293B",
    homeTextColor: "#FFFFFF",
    accentColor: "#CC0000",
  },
  HUL: {
    fullName: "Hull City",
    pillName: "Hull City",
    venue: "MKM Stadium",
    primaryColor: "#B45309",
    homeTextColor: "#FFFFFF",
    accentColor: "#111827",
  },
  IPS: {
    fullName: "Ipswich Town",
    pillName: "Ipswich Town",
    venue: "Portman Road",
    primaryColor: "#1D4ED8",
    homeTextColor: "#FFFFFF",
    accentColor: "#1E3A8A",
  },
  LEE: {
    fullName: "Leeds United",
    pillName: "Leeds United",
    venue: "Elland Road",
    primaryColor: "#1D428A",
    homeTextColor: "#FFFFFF",
    accentColor: "#EAB308",
  },
  LEI: {
    fullName: "Leicester City",
    pillName: "Leicester",
    venue: "King Power Stadium",
    primaryColor: "#003090",
    homeTextColor: "#FFFFFF",
    accentColor: "#FDBE11",
  },
  LIV: {
    fullName: "Liverpool",
    pillName: "Liverpool",
    venue: "Anfield",
    primaryColor: "#C8102E",
    homeTextColor: "#FFFFFF",
    accentColor: "#00B2A9",
  },
  MCI: {
    fullName: "Manchester City",
    pillName: "Man City",
    venue: "Etihad Stadium",
    primaryColor: "#0284C7",
    homeTextColor: "#FFFFFF",
    accentColor: "#1C2C5B",
  },
  MUN: {
    fullName: "Manchester United",
    pillName: "Man Utd",
    venue: "Old Trafford",
    primaryColor: "#C8102E",
    homeTextColor: "#FFFFFF",
    accentColor: "#991B1B",
  },
  NEW: {
    fullName: "Newcastle United",
    pillName: "Newcastle",
    venue: "St James' Park",
    primaryColor: "#18181B",
    homeTextColor: "#FFFFFF",
    accentColor: "#3F3F46",
  },
  NFO: {
    fullName: "Nottingham Forest",
    pillName: "Nott'm Forest",
    venue: "City Ground",
    primaryColor: "#DD0000",
    homeTextColor: "#FFFFFF",
    accentColor: "#990000",
  },
  SOU: {
    fullName: "Southampton",
    pillName: "Southampton",
    venue: "St Mary's Stadium",
    primaryColor: "#D71920",
    homeTextColor: "#FFFFFF",
    accentColor: "#1E293B",
  },
  SUN: {
    fullName: "Sunderland",
    pillName: "Sunderland",
    venue: "Stadium of Light",
    primaryColor: "#D91A2A",
    homeTextColor: "#FFFFFF",
    accentColor: "#1E293B",
  },
  TOT: {
    fullName: "Tottenham Hotspur",
    pillName: "Tottenham",
    venue: "Tottenham Hotspur Stadium",
    primaryColor: "#132257",
    homeTextColor: "#FFFFFF",
    accentColor: "#0B163B",
  },
  WHU: {
    fullName: "West Ham United",
    pillName: "West Ham",
    venue: "London Stadium",
    primaryColor: "#7A263A",
    homeTextColor: "#FFFFFF",
    accentColor: "#1BB1E7",
  },
  WOL: {
    fullName: "Wolverhampton Wanderers",
    pillName: "Wolves",
    venue: "Molineux Stadium",
    primaryColor: "#B45309",
    homeTextColor: "#FFFFFF",
    accentColor: "#111827",
  },
};

/**
 * Historical point of no return (MW 8–38).
 * For each matchweek (games played), this sits 1 point below the lowest cumulative total
 * of any team that survived in the 31 completed 38-game Premier League seasons since 1995–96.
 */
const HISTORICAL_POINT_OF_NO_RETURN: Array<{ mw: number; points: number }> = [
  { mw: 8, points: 0 },
  { mw: 9, points: 1 },
  { mw: 10, points: 2 },
  { mw: 11, points: 3 },
  { mw: 12, points: 4 },
  { mw: 13, points: 5 },
  { mw: 14, points: 6 },
  { mw: 15, points: 7 },
  { mw: 16, points: 8 },
  { mw: 17, points: 9 },
  { mw: 18, points: 9 },
  { mw: 19, points: 9 },
  { mw: 20, points: 10 },
  { mw: 21, points: 11 },
  { mw: 22, points: 12 },
  { mw: 23, points: 12 },
  { mw: 24, points: 15 },
  { mw: 25, points: 16 },
  { mw: 26, points: 16 },
  { mw: 27, points: 17 },
  { mw: 28, points: 17 },
  { mw: 29, points: 18 },
  { mw: 30, points: 21 },
  { mw: 31, points: 22 },
  { mw: 32, points: 23 },
  { mw: 33, points: 23 },
  { mw: 34, points: 26 },
  { mw: 35, points: 26 },
  { mw: 36, points: 29 },
  { mw: 37, points: 30 },
  { mw: 38, points: 33 },
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

function inferSeasonLabel(events: FplEvent[]): string {
  const first = events.find((e) => e.id === 1)?.deadline_time;
  if (!first) return "2026–27";
  const startYear = new Date(first).getUTCFullYear();
  const endShort = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}–${endShort}`;
}

async function main() {
  console.log("Fetching Premier League data from FPL API...");
  const [bootstrap, fixtures] = await Promise.all([
    fetchJson<{ teams: FplTeam[]; events: FplEvent[] }>(FPL_BOOTSTRAP_URL),
    fetchJson<FplFixture[]>(FPL_FIXTURES_URL),
  ]);

  const seasonLabel = inferSeasonLabel(bootstrap.events);
  const teamById = new Map<number, FplTeam>(bootstrap.teams.map((t) => [t.id, t]));

  const teamsData = bootstrap.teams.map((fplTeam) => {
    const meta = CLUB_META[fplTeam.short_name] ?? {
      fullName: fplTeam.name,
      pillName: fplTeam.name,
      venue: `${fplTeam.name} Stadium`,
      primaryColor: "#334155",
      homeTextColor: "#FFFFFF",
      accentColor: "#0F172A",
    };

    const teamFixtures = fixtures
      .filter((f) => f.team_h === fplTeam.id || f.team_a === fplTeam.id)
      .map((f) => {
        const isHome = f.team_h === fplTeam.id;
        const oppId = isHome ? f.team_a : f.team_h;
        const oppTeam = teamById.get(oppId);
        const oppShort = oppTeam?.short_name ?? "TBD";
        const oppMeta = CLUB_META[oppShort];
        const isFinished =
          (f.finished || f.finished_provisional) &&
          f.team_h_score !== null &&
          f.team_a_score !== null;

        const goalsFor = isFinished ? (isHome ? f.team_h_score! : f.team_a_score!) : null;
        const goalsAgainst = isFinished ? (isHome ? f.team_a_score! : f.team_h_score!) : null;

        let result: "W" | "D" | "L" | null = null;
        let points: number | null = null;
        if (goalsFor !== null && goalsAgainst !== null) {
          if (goalsFor > goalsAgainst) {
            result = "W";
            points = 3;
          } else if (goalsFor === goalsAgainst) {
            result = "D";
            points = 1;
          } else {
            result = "L";
            points = 0;
          }
        }

        return {
          fixtureId: f.id,
          event: f.event,
          kickoffTime: f.kickoff_time,
          opponentId: oppId,
          opponentShort: oppShort,
          opponentName: oppMeta?.pillName ?? oppTeam?.name ?? oppShort,
          isHome,
          finished: isFinished,
          goalsFor,
          goalsAgainst,
          result,
          points,
        };
      });

    // Sort finished matches chronologically first, then unplayed matches chronologically
    const sortBySchedule = (
      a: (typeof teamFixtures)[number],
      b: (typeof teamFixtures)[number]
    ) => {
      const timeA = a.kickoffTime ? Date.parse(a.kickoffTime) : Number.MAX_SAFE_INTEGER;
      const timeB = b.kickoffTime ? Date.parse(b.kickoffTime) : Number.MAX_SAFE_INTEGER;
      if (timeA !== timeB) return timeA - timeB;
      const evA = a.event ?? 99;
      const evB = b.event ?? 99;
      if (evA !== evB) return evA - evB;
      return a.fixtureId - b.fixtureId;
    };

    const finishedMatches = teamFixtures.filter((m) => m.finished).sort(sortBySchedule);
    const remainingMatches = teamFixtures.filter((m) => !m.finished).sort(sortBySchedule);
    const ordered = [...finishedMatches, ...remainingMatches];

    let cumPts = 0;
    let won = 0;
    let drawn = 0;
    let lost = 0;
    let gf = 0;
    let ga = 0;

    const matches = ordered.map((m, idx) => {
      if (m.finished && m.points !== null) {
        cumPts += m.points;
        if (m.result === "W") won++;
        else if (m.result === "D") drawn++;
        else if (m.result === "L") lost++;
        gf += m.goalsFor ?? 0;
        ga += m.goalsAgainst ?? 0;
      }
      return {
        ...m,
        gameNumber: idx + 1,
        cumulativePoints: m.finished ? cumPts : null,
      };
    });

    return {
      id: fplTeam.id,
      code: fplTeam.code,
      slug: slugify(meta.pillName),
      name: meta.fullName,
      shortName: fplTeam.short_name,
      pillName: meta.pillName,
      venue: meta.venue,
      primaryColor: meta.primaryColor,
      homeTextColor: meta.homeTextColor,
      accentColor: meta.accentColor,
      position: 0,
      played: finishedMatches.length,
      won,
      drawn,
      lost,
      gf,
      ga,
      gd: gf - ga,
      points: cumPts,
      matches,
    };
  });

  // Compute league table positions
  const sortedForTable = [...teamsData].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.gd !== a.gd) return b.gd - a.gd;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return a.name.localeCompare(b.name);
  });
  sortedForTable.forEach((t, idx) => {
    t.position = idx + 1;
  });

  const payload = {
    season: seasonLabel,
    source: "Fantasy Premier League API",
    updatedAt: new Date().toISOString(),
    historicalPointOfNoReturn: HISTORICAL_POINT_OF_NO_RETURN,
    teams: sortedForTable,
  };

  const outPath = resolve(import.meta.dir, "../src/data/season.json");
  const forceWrite = process.argv.includes("--force");

  if (!forceWrite && existsSync(outPath)) {
    try {
      const existing = JSON.parse(readFileSync(outPath, "utf8"));
      const stripUpdatedAt = (obj: Record<string, unknown>) => {
        const { updatedAt: _ignored, ...rest } = obj;
        return JSON.stringify(rest);
      };
      if (stripUpdatedAt(existing) === stripUpdatedAt(payload)) {
        console.log("No match results or fixture changes detected; keeping existing season.json.");
        return;
      }
    } catch {
      // Fall through and rewrite if existing file is unreadable
    }
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf8");

  console.log(`Wrote ${outPath} (${payload.teams.length} teams, season ${seasonLabel})`);
  console.log("\nCurrent Premier League Table:");
  for (const t of sortedForTable) {
    console.log(
      `${String(t.position).padStart(2, " ")}. ${t.name.padEnd(25, " ")} P:${String(t.played).padStart(2)}  W:${String(t.won).padStart(2)} D:${String(t.drawn).padStart(2)} L:${String(t.lost).padStart(2)}  GD:${String(t.gd).padStart(3)}  Pts:${String(t.points).padStart(2)}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
