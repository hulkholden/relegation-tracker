import seasonRaw from "./data/season.json";
import type {
  MatchOutcome,
  PredictionMap,
  ProjectionAnalysis,
  SeasonData,
  TeamData,
  TimelinePoint,
} from "./types.ts";
import {
  analyzeTeamProjection,
  buildPresetPredictions,
  cycleOutcome,
  decodePredictionsParam,
  encodePredictionsParam,
  formatFullDate,
  formatShortDate,
  type ScenarioPreset,
} from "./model.ts";
import { renderChart } from "./chart.ts";

const seasonData = seasonRaw as SeasonData;
const STORAGE_KEY = `pl-relegation-preds:${seasonData.season}`;

// State: per-team slug predictions
type StoredPredictions = Record<string, PredictionMap>;

function loadStoredPredictions(): StoredPredictions {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as StoredPredictions) : {};
  } catch {
    return {};
  }
}

function saveStoredPredictions(all: StoredPredictions): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

const storedPredictions: StoredPredictions = loadStoredPredictions();

function findTeamBySlug(slug: string | null): TeamData {
  if (slug) {
    const found = seasonData.teams.find(
      (t) => t.slug === slug || t.shortName.toLowerCase() === slug.toLowerCase()
    );
    if (found) return found;
  }
  return (
    seasonData.teams.find((t) => t.shortName === "MUN") ?? seasonData.teams[0]
  );
}

// Parse initial state from URL params (?team=man-utd&p=LDWW...)
const initialParams = new URLSearchParams(window.location.search);
let activeTeam: TeamData = findTeamBySlug(initialParams.get("team"));
let activePreset: ScenarioPreset | null = null;

const urlPreds = initialParams.get("p");
if (urlPreds) {
  storedPredictions[activeTeam.slug] = decodePredictionsParam(activeTeam, urlPreds);
  saveStoredPredictions(storedPredictions);
}

function getTeamPredictions(team: TeamData): PredictionMap {
  return storedPredictions[team.slug] ?? {};
}

function setTeamPredictions(team: TeamData, next: PredictionMap): void {
  storedPredictions[team.slug] = next;
  saveStoredPredictions(storedPredictions);
  syncUrl(team, next);
}

function syncUrl(team: TeamData, preds: PredictionMap): void {
  const params = new URLSearchParams();
  params.set("team", team.slug);
  const encoded = encodePredictionsParam(team, preds);
  if (encoded) params.set("p", encoded);
  const nextUrl = `${window.location.pathname}?${params.toString()}`;
  window.history.replaceState(null, "", nextUrl);
}

// DOM References
const teamSelectEl = document.getElementById("team-select") as HTMLSelectElement;
const brandBadgeEl = document.getElementById("brand-badge") as HTMLElement;
const seasonKickerEl = document.getElementById("season-kicker") as HTMLElement;
const dataUpdatedEl = document.getElementById("data-updated") as HTMLElement;
const footerUpdatedEl = document.getElementById("footer-updated") as HTMLElement;
const pageTitleEl = document.getElementById("main-content") as HTMLElement;
const kpiGridEl = document.getElementById("kpi-grid") as HTMLElement;
const chartRootEl = document.getElementById("chart-root") as HTMLElement;
const chartCaptionEl = document.getElementById("chart-caption") as HTMLElement;
const predictorHeadingEl = document.getElementById("predictor-heading") as HTMLElement;
const predictorTallyEl = document.getElementById("predictor-tally") as HTMLElement;
const fixturesGridEl = document.getElementById("fixtures-grid") as HTMLElement;
const standingsBodyEl = document.getElementById("standings-body") as HTMLElement;
const tooltipEl = document.getElementById("chart-tooltip") as HTMLElement;
const liveAnnouncerEl = document.getElementById("live-announcer") as HTMLElement;
const shareBtn = document.getElementById("share-btn") as HTMLButtonElement;
const clearBtn = document.getElementById("clear-btn") as HTMLButtonElement;
const presetButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-preset]")
);

function announce(message: string): void {
  liveAnnouncerEl.textContent = "";
  requestAnimationFrame(() => {
    liveAnnouncerEl.textContent = message;
  });
}

function populateTeamSelect(): void {
  // Keep the <button><selectedcontent></selectedcontent></button> child for base-select
  const existingOptions = Array.from(teamSelectEl.querySelectorAll("option"));
  existingOptions.forEach((opt) => opt.remove());

  for (const team of seasonData.teams) {
    const opt = document.createElement("option");
    opt.value = team.slug;

    // Rich content for appearance: base-select, readable plain text fallback otherwise
    const swatch = document.createElement("span");
    swatch.className = "opt-swatch";
    swatch.style.backgroundColor = team.primaryColor;
    swatch.setAttribute("aria-hidden", "true");

    const rank = document.createElement("span");
    rank.className = "opt-rank";
    rank.textContent = `#${team.position}`;

    const space1 = document.createTextNode(" ");

    const name = document.createElement("span");
    name.className = "opt-name";
    name.textContent = team.name;

    const sep = document.createElement("span");
    sep.className = "visually-hidden";
    sep.textContent = " — ";

    const pts = document.createElement("span");
    pts.className = "opt-pts";
    pts.textContent = `${team.points} pts`;

    opt.append(swatch, rank, space1, name, sep, pts);
    if (team.slug === activeTeam.slug) {
      opt.selected = true;
    }
    teamSelectEl.appendChild(opt);
  }
  teamSelectEl.value = activeTeam.slug;
}

function renderHeadline(team: TeamData, analysis: ProjectionAnalysis): string {
  if (analysis.alreadyClearedSeasonLine) {
    return `${team.name} have already cleared the historical point of no return (${team.points} pts)`;
  }
  if (analysis.firstActualCrossing) {
    return `${team.name} have already crossed a relegation line no team has ever escaped`;
  }
  return `How close is ${team.name} to a relegation no team has ever escaped?`;
}

function ptsWord(n: number): string {
  return Math.abs(n) === 1 ? "pt" : "pts";
}

function renderKpis(team: TeamData, analysis: ProjectionAnalysis): void {
  const marginText =
    analysis.currentMargin !== null
      ? analysis.currentMargin > 0
        ? `+${analysis.currentMargin} ${ptsWord(analysis.currentMargin)}`
        : analysis.currentMargin === 0
          ? "0 pts (on line)"
          : `${analysis.currentMargin} ${ptsWord(analysis.currentMargin)}`
      : "N/A";

  const marginMeta =
    analysis.currentThreshold !== null
      ? `vs ${analysis.currentThreshold}-pt line at MW ${analysis.playedCount}`
      : `First threshold starts at MW 8`;

  const marginTone =
    analysis.currentMargin !== null && analysis.currentMargin <= 0
      ? "is-danger"
      : analysis.alreadyClearedSeasonLine
        ? "is-safe"
        : "";

  let verdictValue: string;
  let verdictMeta: string;
  let verdictTone = "";

  if (analysis.alreadyClearedSeasonLine) {
    verdictValue = "Already safe";
    verdictMeta = `${team.points} pts beats the 33-pt MW 38 line by +${team.points - 33}`;
    verdictTone = "is-safe";
  } else if (analysis.firstActualCrossing) {
    verdictValue = `Crossed at MW ${analysis.firstActualCrossing.gameNumber}`;
    verdictMeta = `${analysis.firstActualCrossing.cumulativePoints} pts vs ${analysis.firstActualCrossing.threshold}-pt threshold`;
    verdictTone = "is-danger";
  } else if (analysis.clearsAllThresholds) {
    verdictValue = "Stays above line";
    verdictMeta = `Projected ${analysis.finalPoints} pts (+${analysis.finalMargin} ${ptsWord(analysis.finalMargin)} above 33-pt line)`;
    verdictTone = "is-safe";
  } else if (analysis.firstProjectedCrossing) {
    const hit = analysis.firstProjectedCrossing;
    verdictValue = `Hits line at MW ${hit.gameNumber}`;
    verdictMeta = `${hit.match.opponentName} (${hit.match.isHome ? "H" : "A"}) · ${hit.cumulativePoints} vs ${hit.threshold} pts`;
    verdictTone = "is-danger";
  } else {
    verdictValue = `${analysis.pointsNeededFor34} pts needed`;
    verdictMeta = "To surpass the 33-pt MW 38 line";
  }

  const projMeta =
    analysis.predictedCount > 0
      ? `+${analysis.predictedPointsGained} pts from ${analysis.predictedCount}/${analysis.remainingCount} predicted`
      : `${analysis.remainingCount} fixtures left (predict below)`;

  kpiGridEl.innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">Current Standing</span>
      <span class="kpi-value">#${team.position} · ${team.points} pts</span>
      <span class="kpi-meta">${team.won}W · ${team.drawn}D · ${team.lost}L &nbsp;|&nbsp; GD ${team.gd >= 0 ? `+${team.gd}` : team.gd} (${team.played} played)</span>
    </div>
    <div class="kpi-card ${marginTone}">
      <span class="kpi-label">Current Safety Margin</span>
      <span class="kpi-value">${marginText}</span>
      <span class="kpi-meta">${marginMeta}</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Projected Final (MW 38)</span>
      <span class="kpi-value">${analysis.finalPoints} pts</span>
      <span class="kpi-meta">${projMeta}</span>
    </div>
    <div class="kpi-card ${verdictTone}">
      <span class="kpi-label">Point of No Return</span>
      <span class="kpi-value">${verdictValue}</span>
      <span class="kpi-meta">${verdictMeta}</span>
    </div>
  `;
}

function renderFixturesGrid(team: TeamData, analysis: ProjectionAnalysis): void {
  const remaining = analysis.timeline.filter((pt) => !pt.match.finished);

  predictorHeadingEl.textContent = `${team.name} — Remaining Fixtures (${remaining.length})`;

  if (analysis.predictedCount > 0) {
    predictorTallyEl.innerHTML = `
      <span class="tally-pill w">${analysis.predictedWins}W</span>
      <span class="tally-pill d">${analysis.predictedDraws}D</span>
      <span class="tally-pill l">${analysis.predictedLosses}L</span>
      <span class="tally-pill">+${analysis.predictedPointsGained} pts</span>
    `;
  } else {
    predictorTallyEl.innerHTML = `<span class="tally-pill">0 / ${remaining.length} predicted</span>`;
  }

  fixturesGridEl.replaceChildren();

  for (const pt of remaining) {
    const m = pt.match;
    const card = document.createElement("div");
    card.className = `fixture-card${pt.isAtOrBelowLine ? " is-danger" : ""}`;

    const top = document.createElement("div");
    top.className = "fixture-card-top";
    const mwSpan = document.createElement("span");
    mwSpan.className = "fixture-mw";
    mwSpan.textContent = `MW ${pt.gameNumber}`;
    const dateSpan = document.createElement("span");
    dateSpan.textContent = formatShortDate(m.kickoffTime);
    top.append(mwSpan, dateSpan);

    const mid = document.createElement("div");
    mid.className = "fixture-card-mid";

    const oppWrap = document.createElement("div");
    oppWrap.className = "fixture-opp";
    const ha = document.createElement("span");
    ha.className = `ha-badge ${m.isHome ? "is-home" : "is-away"}`;
    ha.textContent = m.isHome ? "H" : "A";
    const oppName = document.createElement("span");
    oppName.className = "fixture-opp-name";
    oppName.textContent = m.opponentName;
    oppWrap.append(ha, oppName);

    const ptsMeta = document.createElement("span");
    ptsMeta.className = "fixture-pts-meta";
    const threshTxt = pt.threshold !== null ? ` / ${pt.threshold}` : "";
    ptsMeta.textContent = `${pt.cumulativePoints} pts${threshTxt}`;
    ptsMeta.title =
      pt.threshold !== null
        ? `Projected ${pt.cumulativePoints} pts vs ${pt.threshold}-pt historical line`
        : `Projected ${pt.cumulativePoints} pts`;

    mid.append(oppWrap, ptsMeta);

    const btnGroup = document.createElement("div");
    btnGroup.className = "wdl-group";
    btnGroup.setAttribute("role", "group");
    btnGroup.setAttribute(
      "aria-label",
      `MW ${pt.gameNumber} ${m.opponentName} (${m.isHome ? "Home" : "Away"}) prediction`
    );

    const outcomes: Array<{ code: MatchOutcome; label: string; cls: string }> = [
      { code: "W", label: "Win", cls: "wdl-w" },
      { code: "D", label: "Draw", cls: "wdl-d" },
      { code: "L", label: "Loss", cls: "wdl-l" },
    ];

    for (const o of outcomes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `wdl-btn ${o.cls}`;
      const isSelected = pt.prediction === o.code;
      btn.setAttribute("aria-pressed", String(isSelected));
      btn.setAttribute(
        "aria-label",
        `Predict ${o.label} vs ${m.opponentName} (${m.isHome ? "Home" : "Away"}), MW ${pt.gameNumber}`
      );
      btn.textContent = o.code;
      btn.addEventListener("click", () => {
        setSinglePrediction(m.fixtureId, isSelected ? null : o.code);
      });
      btnGroup.appendChild(btn);
    }

    card.append(top, mid, btnGroup);
    fixturesGridEl.appendChild(card);
  }
}

function renderStandingsTable(): void {
  standingsBodyEl.replaceChildren();
  const thresholdByMw = new Map(
    seasonData.historicalPointOfNoReturn.map((t) => [t.mw, t.points])
  );

  for (const team of seasonData.teams) {
    const tr = document.createElement("tr");
    tr.className = `standings-row${team.slug === activeTeam.slug ? " is-selected" : ""}${team.position === 17 ? " is-relegation-cutoff" : ""}`;

    const thresh = thresholdByMw.get(team.played) ?? null;
    const margin = thresh !== null ? team.points - thresh : null;
    const marginStr =
      margin === null ? "—" : margin > 0 ? `+${margin}` : String(margin);
    const marginCls =
      margin === null
        ? ""
        : margin <= 0
          ? "margin-neg"
          : margin <= 6
            ? "margin-tight"
            : "margin-pos";

    let statusLabel: string;
    let statusCls: string;
    if (team.points > 33) {
      statusLabel = "Cleared 33-pt line";
      statusCls = "safe";
    } else if (margin !== null && margin <= 0) {
      statusLabel = "At / below line";
      statusCls = "danger";
    } else if (margin !== null && margin <= 6) {
      statusLabel = "Relegation watch";
      statusCls = "watch";
    } else {
      statusLabel = "Comfortable";
      statusCls = "safe";
    }

    tr.innerHTML = `
      <td class="col-num">${team.position}</td>
      <td>
        <button type="button" class="club-row-btn" data-team-slug="${team.slug}">
          <span class="club-dot" style="background:${team.primaryColor}" aria-hidden="true"></span>
          <span>${team.name}</span>
        </button>
      </td>
      <td class="col-num">${team.played}</td>
      <td class="col-num">${team.won}</td>
      <td class="col-num">${team.drawn}</td>
      <td class="col-num">${team.lost}</td>
      <td class="col-num">${team.gd >= 0 ? `+${team.gd}` : team.gd}</td>
      <td class="col-num"><strong>${team.points}</strong></td>
      <td class="col-num ${marginCls}">${marginStr}</td>
      <td><span class="status-pill ${statusCls}">${statusLabel}</span></td>
    `;

    tr.addEventListener("click", () => {
      selectTeam(team.slug, true);
    });

    standingsBodyEl.appendChild(tr);
  }
}

function showTooltip(
  pt: TimelinePoint | null,
  clientX: number,
  clientY: number
): void {
  if (!pt) {
    tooltipEl.hidden = true;
    return;
  }

  const m = pt.match;
  const venueTag = m.isHome ? "H" : "A";
  const resultLine = m.finished
    ? `Result: <strong>${m.goalsFor}–${m.goalsAgainst} (${m.result}, +${m.points} pts)</strong>`
    : pt.prediction
      ? `Prediction: <strong>${pt.prediction === "W" ? "Win (+3)" : pt.prediction === "D" ? "Draw (+1)" : "Loss (+0)"}</strong>`
      : `Prediction: <strong>Unset (+0)</strong>`;

  let statusHtml = "";
  if (pt.threshold !== null) {
    if (pt.isAtOrBelowLine) {
      statusHtml = `<div class="tt-danger">At or below point of no return (${pt.cumulativePoints} vs ${pt.threshold})</div>`;
    } else {
      statusHtml = `<div class="tt-safe">+${pt.margin} pts above point of no return (${pt.threshold})</div>`;
    }
  }

  tooltipEl.innerHTML = `
    <div class="tt-header">
      <span>MW ${pt.gameNumber}${m.event && m.event !== pt.gameNumber ? ` (GW ${m.event})` : ""}</span>
      <span class="tt-date">${formatShortDate(m.kickoffTime)}</span>
    </div>
    <div class="tt-match">${m.opponentName} (${venueTag})</div>
    <div class="tt-row"><span>${m.finished ? "Actual" : "Projected"}</span><span>${resultLine}</span></div>
    <div class="tt-row"><span>Cumulative points</span><strong>${pt.cumulativePoints} pts</strong></div>
    ${pt.threshold !== null ? `<div class="tt-row"><span>Point of no return</span><strong>${pt.threshold} pts</strong></div>` : ""}
    ${statusHtml}
    ${!m.finished ? `<div class="tt-hint">Click to cycle W / D / L</div>` : ""}
  `;

  tooltipEl.hidden = false;

  // Keep tooltip inside viewport bounds
  const pad = 14;
  const rect = tooltipEl.getBoundingClientRect();
  let left = clientX + 14;
  let top = clientY - rect.height - 14;

  if (left + rect.width + pad > window.innerWidth) {
    left = clientX - rect.width - 14;
  }
  if (left < pad) left = pad;
  if (top < pad) {
    top = clientY + 18;
  }
  if (top + rect.height + pad > window.innerHeight) {
    top = window.innerHeight - rect.height - pad;
  }

  tooltipEl.style.left = `${left}px`;
  tooltipEl.style.top = `${top}px`;
}

function setSinglePrediction(fixtureId: number, value: MatchOutcome | null): void {
  activePreset = null;
  const current = { ...getTeamPredictions(activeTeam) };
  if (value === null) {
    delete current[fixtureId];
  } else {
    current[fixtureId] = value;
  }
  setTeamPredictions(activeTeam, current);
  renderAll();
}

function cycleSinglePrediction(fixtureId: number, reverse: boolean): void {
  const current = getTeamPredictions(activeTeam)[fixtureId] ?? null;
  const next = cycleOutcome(current, reverse);
  setSinglePrediction(fixtureId, next);
}

function applyPreset(preset: ScenarioPreset): void {
  activePreset = preset === "clear" ? null : preset;
  const next = buildPresetPredictions(
    activeTeam,
    seasonData.historicalPointOfNoReturn,
    preset
  );
  setTeamPredictions(activeTeam, next);
  renderAll();
  const labelMap: Record<ScenarioPreset, string> = {
    clear: "Cleared all predictions",
    "min-survive": "Applied minimum survival path",
    "current-pace": "Applied current season pace",
    "home-w-away-l": "Applied Home Win / Away Loss preset",
    "home-w-away-d": "Applied Home Win / Away Draw preset",
    "all-w": "Predicted all wins",
    "all-d": "Predicted all draws",
    "all-l": "Predicted all losses",
  };
  announce(`${labelMap[preset]} for ${activeTeam.name}.`);
}

function selectTeam(slug: string, scrollToTop = false): void {
  activeTeam = findTeamBySlug(slug);
  activePreset = null;
  teamSelectEl.value = activeTeam.slug;
  syncUrl(activeTeam, getTeamPredictions(activeTeam));
  renderAll();
  announce(`Switched to ${activeTeam.name}, currently #${activeTeam.position} with ${activeTeam.points} points.`);
  if (scrollToTop) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function renderAll(): void {
  const preds = getTeamPredictions(activeTeam);
  const analysis = analyzeTeamProjection(
    activeTeam,
    seasonData.historicalPointOfNoReturn,
    preds
  );

  // Update club theme CSS variables
  document.documentElement.style.setProperty("--club-primary", activeTeam.primaryColor);
  document.documentElement.style.setProperty("--club-fg", activeTeam.homeTextColor);
  brandBadgeEl.textContent = activeTeam.shortName;

  const headline = renderHeadline(activeTeam, analysis);
  pageTitleEl.textContent = headline;
  document.title = `${activeTeam.name} | Premier League Point of No Return`;

  clearBtn.disabled = analysis.predictedCount === 0;

  for (const btn of presetButtons) {
    btn.classList.toggle("is-active", btn.dataset.preset === activePreset);
  }

  renderKpis(activeTeam, analysis);

  renderChart(
    chartRootEl,
    activeTeam,
    seasonData.historicalPointOfNoReturn,
    analysis,
    seasonData.season,
    {
      onCycleMatch: cycleSinglePrediction,
      onSetMatch: setSinglePrediction,
      onHoverPoint: showTooltip,
    }
  );

  chartCaptionEl.textContent = `Historical point of no return: for each matchweek (games played), the dashed line sits 1 point below the lowest cumulative total of any team that survived in the 31 completed 38-game Premier League seasons since 1995–96, so every team at or below it was relegated. Fixtures & results as of ${formatFullDate(seasonData.updatedAt)}.`;

  renderFixturesGrid(activeTeam, analysis);
  renderStandingsTable();
}

// Initialize static metadata & listeners
seasonKickerEl.textContent = `Premier League ${seasonData.season} · Relegation Tracker`;
dataUpdatedEl.textContent = `Results updated ${formatFullDate(seasonData.updatedAt)}`;
footerUpdatedEl.textContent = `last synced ${formatFullDate(seasonData.updatedAt)}`;

populateTeamSelect();

teamSelectEl.addEventListener("change", () => {
  selectTeam(teamSelectEl.value);
});

clearBtn.addEventListener("click", () => {
  applyPreset("clear");
});

for (const btn of presetButtons) {
  btn.addEventListener("click", () => {
    const preset = btn.dataset.preset as ScenarioPreset | undefined;
    if (preset) applyPreset(preset);
  });
}

shareBtn.addEventListener("click", async () => {
  syncUrl(activeTeam, getTeamPredictions(activeTeam));
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    const original = shareBtn.textContent;
    shareBtn.textContent = "Link copied!";
    announce("Scenario link copied to clipboard.");
    setTimeout(() => {
      shareBtn.textContent = original;
    }, 1800);
  } catch {
    window.prompt("Copy this link to share your prediction scenario:", url);
  }
});

renderAll();
