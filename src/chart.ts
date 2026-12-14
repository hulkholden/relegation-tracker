import type {
  MatchOutcome,
  ProjectionAnalysis,
  TeamData,
  ThresholdPoint,
  TimelinePoint,
} from "./types.ts";
import { formatShortDate } from "./model.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

function ptsWord(n: number): string {
  return Math.abs(n) === 1 ? "pt" : "pts";
}

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export interface ChartCallbacks {
  onCycleMatch: (fixtureId: number, reverse: boolean) => void;
  onSetMatch: (fixtureId: number, value: MatchOutcome | null) => void;
  onHoverPoint: (point: TimelinePoint | null, clientX: number, clientY: number) => void;
}

const OUTCOME_COLORS: Record<MatchOutcome, { bg: string; fg: string }> = {
  W: { bg: "#15803D", fg: "#FFFFFF" },
  D: { bg: "#B45309", fg: "#FFFFFF" },
  L: { bg: "#BE123C", fg: "#FFFFFF" },
};

export function renderChart(
  container: HTMLElement,
  team: TeamData,
  thresholds: ThresholdPoint[],
  analysis: ProjectionAnalysis,
  seasonLabel: string,
  callbacks: ChartCallbacks
): void {
  const W = 1240;
  const H = 626;

  // Plot geometry (aligned across top chart & bottom fixture strip)
  const padLeft = 72;
  const padRight = 28;
  const plotLeft = padLeft;
  const plotRight = W - padRight;
  const plotWidth = plotRight - plotLeft;

  const topPanelTop = 28;
  const topPanelBottom = 382;
  const topPanelHeight = topPanelBottom - topPanelTop;

  const fixPanelTop = 406;
  const fixPanelBottom = 562;
  const fixPanelHeight = fixPanelBottom - fixPanelTop;

  // X mapping: 0.25 .. 38.85 (matches matplotlib xlim 0.2 .. 38.9)
  const xMin = 0.25;
  const xMax = 38.85;
  const xOf = (mw: number) =>
    plotLeft + ((mw - xMin) / (xMax - xMin)) * plotWidth;
  const colStep = xOf(2) - xOf(1);

  // Y mapping: dynamically expands when team/projection exceeds 34 pts
  const yMin = -1.2;
  const rawTop = Math.max(36.2, analysis.maxPoints + 4.5);
  const yMax = rawTop <= 37 ? 36.5 : Math.ceil(rawTop / 5) * 5 + 2;
  const yOf = (pts: number) =>
    topPanelBottom - ((pts - yMin) / (yMax - yMin)) * topPanelHeight;

  // Compute crisp Y ticks
  const tickStep = yMax <= 45 ? 5 : yMax <= 80 ? 10 : 15;
  const yTicks: number[] = [];
  for (let v = 0; v <= Math.floor(yMax); v += tickStep) {
    yTicks.push(v);
  }

  const svg = el("svg", {
    class: "chart-svg",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": `${team.name} ${seasonLabel} Premier League cumulative points versus historical relegation point of no return`,
  });

  // Defs for crisp arrowheads & drop shadows
  const defs = el("defs");
  const arrowMarker = el("marker", {
    id: "callout-arrow",
    viewBox: "0 0 10 10",
    refX: 8,
    refY: 5,
    markerWidth: 7,
    markerHeight: 7,
    orient: "auto-start-reverse",
  });
  arrowMarker.appendChild(
    el("path", { d: "M 0 1.5 L 9 5 L 0 8.5 z", fill: "#64748B" })
  );
  defs.appendChild(arrowMarker);

  const safeArrowMarker = el("marker", {
    id: "callout-arrow-safe",
    viewBox: "0 0 10 10",
    refX: 8,
    refY: 5,
    markerWidth: 7,
    markerHeight: 7,
    orient: "auto-start-reverse",
  });
  safeArrowMarker.appendChild(
    el("path", { d: "M 0 1.5 L 9 5 L 0 8.5 z", fill: "#15803D" })
  );
  defs.appendChild(safeArrowMarker);
  svg.appendChild(defs);

  // =========================================================================
  // 1. TOP PANEL BACKGROUND & GRID
  // =========================================================================
  svg.appendChild(
    el("rect", {
      x: plotLeft,
      y: topPanelTop,
      width: plotWidth,
      height: topPanelHeight,
      fill: "#FFFFFF",
    })
  );

  // Horizontal grid lines + Y-axis labels
  const gridGroup = el("g", { class: "chart-grid" });
  for (const tick of yTicks) {
    const y = yOf(tick);
    gridGroup.appendChild(
      el("line", {
        x1: plotLeft,
        y1: y,
        x2: plotRight,
        y2: y,
        stroke: tick === 0 ? "#CBD5E1" : "#E2E8F0",
        "stroke-width": tick === 0 ? 1.1 : 0.85,
      })
    );
    gridGroup.appendChild(
      el(
        "text",
        {
          x: plotLeft - 11,
          y: y + 4,
          "text-anchor": "end",
          class: "axis-tick-text",
        },
        String(tick)
      )
    );
  }

  // Vertical grid lines at every integer matchweek (subtle every MW, slightly stronger every 5)
  for (let mw = 1; mw <= 38; mw++) {
    const x = xOf(mw);
    gridGroup.appendChild(
      el("line", {
        x1: x,
        y1: topPanelTop,
        x2: x,
        y2: topPanelBottom,
        stroke: mw % 5 === 0 ? "#E2E8F0" : "#F1F5F9",
        "stroke-width": mw % 5 === 0 ? 0.9 : 0.7,
      })
    );
  }
  svg.appendChild(gridGroup);

  // =========================================================================
  // 2. HISTORICAL POINT OF NO RETURN (SHADED DANGER ZONE + CENTERED STEPS)
  // =========================================================================
  const stepCoords: Array<[number, number]> = [];
  for (const t of thresholds) {
    stepCoords.push([xOf(t.mw - 0.5), yOf(t.points)]);
    stepCoords.push([xOf(t.mw + 0.5), yOf(t.points)]);
  }

  const areaPoints = [
    `${stepCoords[0][0].toFixed(2)},${topPanelBottom.toFixed(2)}`,
    ...stepCoords.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`),
    `${stepCoords[stepCoords.length - 1][0].toFixed(2)},${topPanelBottom.toFixed(2)}`,
  ].join(" ");

  svg.appendChild(
    el("polygon", {
      points: areaPoints,
      fill: "#EEF2F6",
      opacity: 0.9,
    })
  );

  // Subtle diagonal hatch hint inside danger zone label at bottom-right
  if (yMax <= 55) {
    svg.appendChild(
      el(
        "text",
        {
          x: xOf(33.5),
          y: yOf(3.8),
          "text-anchor": "middle",
          class: "danger-zone-watermark",
        },
        "HISTORICAL RELEGATION ZONE (0% SURVIVAL)"
      )
    );
  }

  const stepPathD = stepCoords
    .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`)
    .join(" ");

  svg.appendChild(
    el("path", {
      d: stepPathD,
      fill: "none",
      stroke: "#1E293B",
      "stroke-width": 2,
      "stroke-dasharray": "6 4",
      "stroke-linejoin": "miter",
    })
  );

  // Endpoint marker & "33 pts" label at MW 38 (place below dot when team line sits right above 33)
  svg.appendChild(
    el("circle", {
      cx: xOf(38),
      cy: yOf(33),
      r: 4,
      fill: "#1E293B",
    })
  );
  const place33Below =
    (analysis.predictedCount > 0 || analysis.alreadyClearedSeasonLine) &&
    analysis.finalPoints >= 33 &&
    analysis.finalPoints <= 39;
  svg.appendChild(
    el(
      "text",
      {
        x: xOf(38),
        y: place33Below ? yOf(33) + 16 : yOf(33) - 10,
        "text-anchor": "middle",
        class: "threshold-end-label",
      },
      "33 pts"
    )
  );

  // =========================================================================
  // 3. VERTICAL DIVIDER BETWEEN PLAYED AND REMAINING
  // =========================================================================
  const dividerX = xOf(analysis.playedCount + 0.5);
  svg.appendChild(
    el("line", {
      x1: dividerX,
      y1: topPanelTop,
      x2: dividerX,
      y2: topPanelBottom,
      stroke: "#94A3B8",
      "stroke-width": 1.3,
      "stroke-dasharray": "2 4",
    })
  );

  if (analysis.remainingCount > 0) {
    svg.appendChild(
      el(
        "text",
        {
          x: dividerX + 8,
          y: topPanelTop + 18,
          class: "divider-label",
        },
        analysis.predictedCount > 0
          ? `Remaining fixtures & predictions (${analysis.predictedCount}/${analysis.remainingCount}) →`
          : "Remaining fixtures →"
      )
    );
  }

  // =========================================================================
  // 4. ACTUAL POINTS LINE (MW 1..played) & PROJECTED LINE (MW played..38)
  // =========================================================================
  const playedTimeline = analysis.timeline.filter((pt) => pt.match.finished);
  const remainingTimeline = analysis.timeline.filter((pt) => !pt.match.finished);
  const lastPlayed = playedTimeline[playedTimeline.length - 1] ?? null;

  // Projected line (if remaining fixtures exist)
  if (lastPlayed && remainingTimeline.length > 0) {
    if (analysis.predictedCount === 0) {
      // Classic flat horizontal dotted line from current tally to crossing MW (or MW 38 if already safe)
      const targetMw = analysis.firstProjectedCrossing
        ? analysis.firstProjectedCrossing.gameNumber
        : 38;
      svg.appendChild(
        el("line", {
          x1: xOf(lastPlayed.gameNumber),
          y1: yOf(lastPlayed.cumulativePoints),
          x2: xOf(targetMw),
          y2: yOf(lastPlayed.cumulativePoints),
          stroke: team.primaryColor,
          "stroke-width": 1.6,
          "stroke-dasharray": "3 4",
          opacity: 0.65,
        })
      );

      // Callout annotation matching the reference chart
      if (analysis.firstProjectedCrossing) {
        const cx = xOf(analysis.firstProjectedCrossing.gameNumber);
        const cy = yOf(analysis.firstProjectedCrossing.cumulativePoints);
        const textX = Math.max(
          dividerX + 68,
          Math.min(plotRight - 90, cx - colStep * 3.4)
        );
        const textY = Math.max(topPanelTop + 44, cy - 66);

        // Curved leader path
        const ctrlX = (textX + cx) / 2 + 12;
        const ctrlY = Math.min(textY + 14, cy - 28);
        svg.appendChild(
          el("path", {
            d: `M ${textX + 2} ${textY + 26} Q ${ctrlX} ${ctrlY} ${cx - 5} ${cy - 6}`,
            fill: "none",
            stroke: "#94A3B8",
            "stroke-width": 1.15,
            "marker-end": "url(#callout-arrow)",
          })
        );

        const calloutG = el("g", { class: "chart-callout" });
        calloutG.appendChild(
          el(
            "text",
            { x: textX, y: textY, "text-anchor": "middle" },
            "Current tally hits"
          )
        );
        calloutG.appendChild(
          el(
            "text",
            { x: textX, y: textY + 13, "text-anchor": "middle" },
            "point of no return"
          )
        );
        calloutG.appendChild(
          el(
            "text",
            { x: textX, y: textY + 26, "text-anchor": "middle", "font-weight": "700" },
            `at MW ${analysis.firstProjectedCrossing.gameNumber}`
          )
        );
        svg.appendChild(calloutG);

        // Danger intersection dot
        svg.appendChild(
          el("circle", {
            cx,
            cy,
            r: 5,
            fill: "#FFFFFF",
            stroke: "#DC2626",
            "stroke-width": 2,
          })
        );
      } else {
        // Already >= 34 pts
        const endX = xOf(38);
        const endY = yOf(lastPlayed.cumulativePoints);
        svg.appendChild(
          el(
            "text",
            {
              x: endX - 10,
              y: Math.max(topPanelTop + 18, endY - 16),
              "text-anchor": "end",
              class: "safe-callout-text",
            },
            `Already clear of 33-pt line (+${analysis.finalMargin} ${ptsWord(analysis.finalMargin)})`
          )
        );
      }
    } else {
      // Active user predictions: draw full projected trajectory from MW played -> MW 38
      const projPoints = [lastPlayed, ...remainingTimeline];
      const projD = projPoints
        .map(
          (pt, idx) =>
            `${idx === 0 ? "M" : "L"} ${xOf(pt.gameNumber).toFixed(2)} ${yOf(pt.cumulativePoints).toFixed(2)}`
        )
        .join(" ");

      svg.appendChild(
        el("path", {
          d: projD,
          fill: "none",
          stroke: team.primaryColor,
          "stroke-width": 2.4,
          "stroke-dasharray": "7 4",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          opacity: 0.9,
        })
      );

      // Projected markers for each remaining matchweek
      for (const pt of remainingTimeline) {
        const cx = xOf(pt.gameNumber);
        const cy = yOf(pt.cumulativePoints);

        // Danger halo if at/below point of no return
        if (pt.isAtOrBelowLine) {
          svg.appendChild(
            el("circle", {
              cx,
              cy,
              r: 8,
              fill: "rgba(220, 38, 38, 0.16)",
              stroke: "#DC2626",
              "stroke-width": 1.25,
            })
          );
        }

        if (pt.prediction) {
          const badge = OUTCOME_COLORS[pt.prediction];
          svg.appendChild(
            el("circle", {
              cx,
              cy,
              r: 4.8,
              fill: badge.bg,
              stroke: "#FFFFFF",
              "stroke-width": 1.4,
            })
          );
        } else {
          svg.appendChild(
            el("circle", {
              cx,
              cy,
              r: 3.4,
              fill: "#FFFFFF",
              stroke: "#94A3B8",
              "stroke-width": 1.4,
            })
          );
        }
      }

      // Projected endpoint badge at MW 38
      const endPt = remainingTimeline[remainingTimeline.length - 1];
      const endX = xOf(38);
      const endY = yOf(endPt.cumulativePoints);
      const isSafe = analysis.clearsAllThresholds;
      const pillBg = isSafe ? "#DCFCE7" : "#FEE2E2";
      const pillBorder = isSafe ? "#15803D" : "#DC2626";
      const pillText = isSafe ? "#14532D" : "#991B1B";

      // Avoid overlapping "33 pts" label if projected total is right around 31–36
      const near33 = Math.abs(endPt.cumulativePoints - 33) <= 3;
      const badgeY = near33 ? Math.max(topPanelTop + 14, endY - 38) : Math.max(topPanelTop + 14, endY - 26);
      const badgeX = endX - 28;

      const endBadgeG = el("g");
      endBadgeG.appendChild(
        el("rect", {
          x: badgeX - 22,
          y: badgeY - 11,
          width: 62,
          height: 21,
          rx: 6,
          fill: pillBg,
          stroke: pillBorder,
          "stroke-width": 1.2,
        })
      );
      endBadgeG.appendChild(
        el(
          "text",
          {
            x: badgeX + 9,
            y: badgeY + 3.5,
            "text-anchor": "middle",
            fill: pillText,
            "font-size": 11.5,
            "font-weight": 700,
            class: "tabular",
          },
          `${endPt.cumulativePoints} pts`
        )
      );
      svg.appendChild(endBadgeG);

      // Callout for first projected crossing if one exists
      if (analysis.firstProjectedCrossing) {
        const hit = analysis.firstProjectedCrossing;
        const hx = xOf(hit.gameNumber);
        const hy = yOf(hit.cumulativePoints);
        const labelX = Math.max(
          dividerX + 75,
          Math.min(plotRight - 105, hx - colStep * 3)
        );
        const labelY = Math.max(topPanelTop + 42, hy - 58);

        svg.appendChild(
          el("path", {
            d: `M ${labelX} ${labelY + 20} Q ${(labelX + hx) / 2} ${Math.min(labelY + 12, hy - 22)} ${hx - 4} ${hy - 9}`,
            fill: "none",
            stroke: "#DC2626",
            "stroke-width": 1.2,
            "marker-end": "url(#callout-arrow)",
          })
        );
        svg.appendChild(
          el(
            "text",
            {
              x: labelX,
              y: labelY,
              "text-anchor": "middle",
              class: "danger-callout-text",
            },
            `Hits line at MW ${hit.gameNumber}`
          )
        );
        svg.appendChild(
          el(
            "text",
            {
              x: labelX,
              y: labelY + 13,
              "text-anchor": "middle",
              class: "chart-callout-sub",
            },
            `(${hit.cumulativePoints} pts vs ${hit.threshold})`
          )
        );
      }
    }
  }

  // Actual completed points line (drawn on top so it's always crisp)
  if (playedTimeline.length > 0) {
    const actualD = playedTimeline
      .map(
        (pt, idx) =>
          `${idx === 0 ? "M" : "L"} ${xOf(pt.gameNumber).toFixed(2)} ${yOf(pt.cumulativePoints).toFixed(2)}`
      )
      .join(" ");

    svg.appendChild(
      el("path", {
        d: actualD,
        fill: "none",
        stroke: team.primaryColor,
        "stroke-width": 2.8,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
    );

    for (const pt of playedTimeline) {
      const cx = xOf(pt.gameNumber);
      const cy = yOf(pt.cumulativePoints);
      if (pt.isAtOrBelowLine) {
        svg.appendChild(
          el("circle", {
            cx,
            cy,
            r: 8,
            fill: "rgba(220, 38, 38, 0.18)",
            stroke: "#DC2626",
            "stroke-width": 1.2,
          })
        );
      }
      svg.appendChild(
        el("circle", {
          cx,
          cy,
          r: 4.8,
          fill: team.primaryColor,
          stroke: "#FFFFFF",
          "stroke-width": 1.5,
        })
      );
    }

    // Current points label above last played point
    if (lastPlayed) {
      const lx = xOf(lastPlayed.gameNumber);
      const ly = yOf(lastPlayed.cumulativePoints);
      svg.appendChild(
        el(
          "text",
          {
            x: lx - 2,
            y: Math.max(topPanelTop + 16, ly - 12),
            "text-anchor": "middle",
            fill: team.primaryColor,
            "font-size": 12.5,
            "font-weight": 800,
            class: "tabular",
          },
          `${lastPlayed.cumulativePoints} pts`
        )
      );
    }
  }

  // =========================================================================
  // 5. TOP PANEL AXES, LABELS & LEGEND BOX
  // =========================================================================
  // Left & bottom spines for top panel
  svg.appendChild(
    el("line", {
      x1: plotLeft,
      y1: topPanelTop,
      x2: plotLeft,
      y2: topPanelBottom,
      stroke: "#CBD5E1",
      "stroke-width": 1,
    })
  );
  svg.appendChild(
    el("line", {
      x1: plotLeft,
      y1: topPanelBottom,
      x2: plotRight,
      y2: topPanelBottom,
      stroke: "#CBD5E1",
      "stroke-width": 1,
    })
  );

  // Y-axis title
  svg.appendChild(
    el(
      "text",
      {
        x: 20,
        y: (topPanelTop + topPanelBottom) / 2,
        transform: `rotate(-90 20 ${(topPanelTop + topPanelBottom) / 2})`,
        "text-anchor": "middle",
        class: "axis-title-text",
      },
      "Cumulative points"
    )
  );

  // Legend box in top-left of main chart
  const showProjLegend = analysis.predictedCount > 0;
  const legendH = showProjLegend ? 72 : 52;
  const legendW = Math.max(255, team.name.length * 7.6 + 150);
  const legX = plotLeft + 14;
  const legY = topPanelTop + 12;

  const legG = el("g", { class: "chart-legend" });
  legG.appendChild(
    el("rect", {
      x: legX,
      y: legY,
      width: legendW,
      height: legendH,
      rx: 6,
      fill: "rgba(255,255,255,0.95)",
      stroke: "#CBD5E1",
      "stroke-width": 1,
    })
  );

  // Row 1: Historical point of no return
  legG.appendChild(
    el("line", {
      x1: legX + 12,
      y1: legY + 17,
      x2: legX + 38,
      y2: legY + 17,
      stroke: "#1E293B",
      "stroke-width": 2,
      "stroke-dasharray": "5 3",
    })
  );
  legG.appendChild(
    el(
      "text",
      { x: legX + 46, y: legY + 21, class: "legend-text" },
      "Historical point of no return"
    )
  );

  // Row 2: Selected Team
  legG.appendChild(
    el("line", {
      x1: legX + 12,
      y1: legY + 37,
      x2: legX + 38,
      y2: legY + 37,
      stroke: team.primaryColor,
      "stroke-width": 2.6,
    })
  );
  legG.appendChild(
    el("circle", {
      cx: legX + 25,
      cy: legY + 37,
      r: 4,
      fill: team.primaryColor,
      stroke: "#FFFFFF",
      "stroke-width": 1.1,
    })
  );
  legG.appendChild(
    el(
      "text",
      { x: legX + 46, y: legY + 41, class: "legend-text" },
      `${team.name} ${seasonLabel} (MW 1–${analysis.playedCount})`
    )
  );

  // Row 3: User projection (when active)
  if (showProjLegend) {
    legG.appendChild(
      el("line", {
        x1: legX + 12,
        y1: legY + 57,
        x2: legX + 38,
        y2: legY + 57,
        stroke: team.primaryColor,
        "stroke-width": 2.2,
        "stroke-dasharray": "5 3",
      })
    );
    legG.appendChild(
      el("circle", {
        cx: legX + 25,
        cy: legY + 57,
        r: 3.8,
        fill: "#15803D",
        stroke: "#FFFFFF",
        "stroke-width": 1,
      })
    );
    legG.appendChild(
      el(
        "text",
        { x: legX + 46, y: legY + 61, class: "legend-text" },
        `Your projection (${analysis.predictedWins}W · ${analysis.predictedDraws}D · ${analysis.predictedLosses}L)`
      )
    );
  }
  svg.appendChild(legG);

  // =========================================================================
  // 6. HOVER HIT TARGETS ON TOP PANEL (MW 1..38)
  // =========================================================================
  const hoverLine = el("line", {
    x1: 0,
    y1: topPanelTop,
    x2: 0,
    y2: topPanelBottom,
    stroke: "#94A3B8",
    "stroke-width": 1,
    "stroke-dasharray": "2 2",
    visibility: "hidden",
    "pointer-events": "none",
  });
  svg.appendChild(hoverLine);

  const hoverGroup = el("g", { class: "chart-hover-zones" });
  for (const pt of analysis.timeline) {
    const cx = xOf(pt.gameNumber);
    const hitRect = el("rect", {
      x: cx - colStep / 2,
      y: topPanelTop,
      width: colStep,
      height: topPanelHeight,
      fill: "transparent",
      class: pt.match.finished ? "hover-col-played" : "hover-col-rem",
    });

    hitRect.addEventListener("pointerenter", (e) => {
      hoverLine.setAttribute("x1", String(cx));
      hoverLine.setAttribute("x2", String(cx));
      hoverLine.setAttribute("visibility", "visible");
      callbacks.onHoverPoint(pt, e.clientX, e.clientY);
    });
    hitRect.addEventListener("pointermove", (e) => {
      callbacks.onHoverPoint(pt, e.clientX, e.clientY);
    });
    hitRect.addEventListener("pointerleave", () => {
      hoverLine.setAttribute("visibility", "hidden");
      callbacks.onHoverPoint(null, 0, 0);
    });
    if (!pt.match.finished) {
      hitRect.addEventListener("click", (e) => {
        callbacks.onCycleMatch(pt.match.fixtureId, e.shiftKey);
      });
      hitRect.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        callbacks.onCycleMatch(pt.match.fixtureId, true);
      });
    }
    hoverGroup.appendChild(hitRect);
  }
  svg.appendChild(hoverGroup);

  // =========================================================================
  // 7. BOTTOM PANEL: COMPLETED SUMMARY CARD + INTERACTIVE FIXTURE PILLS
  // =========================================================================
  // Matching divider line in bottom panel
  svg.appendChild(
    el("line", {
      x1: dividerX,
      y1: fixPanelTop,
      x2: dividerX,
      y2: fixPanelBottom,
      stroke: "#94A3B8",
      "stroke-width": 1.3,
      "stroke-dasharray": "2 4",
    })
  );

  // Bottom axis label ("Remaining fixtures")
  const fixMidY = (fixPanelTop + fixPanelBottom) / 2;
  svg.appendChild(
    el(
      "text",
      {
        x: 34,
        y: fixMidY - 6,
        "text-anchor": "middle",
        class: "fix-axis-label",
      },
      "Remaining"
    )
  );
  svg.appendChild(
    el(
      "text",
      {
        x: 34,
        y: fixMidY + 10,
        "text-anchor": "middle",
        class: "fix-axis-label",
      },
      "fixtures"
    )
  );

  // Left Summary Card (spanning MW 1..played)
  const remainingMatches = remainingTimeline.map((t) => t.match);
  const homeRemCount = remainingMatches.filter((m) => m.isHome).length;
  const awayRemCount = remainingMatches.length - homeRemCount;

  if (analysis.playedCount >= 4) {
    const cardLeft = xOf(0.7);
    const cardRight = xOf(analysis.playedCount + 0.15);
    const cardW = cardRight - cardLeft;
    const cardTop = fixPanelTop + 10;
    const cardH = fixPanelHeight - 20;
    const cardCenterX = cardLeft + cardW / 2;

    svg.appendChild(
      el("rect", {
        x: cardLeft,
        y: cardTop,
        width: cardW,
        height: cardH,
        rx: 10,
        fill: "#F8FAFC",
        stroke: "#E2E8F0",
        "stroke-width": 1.2,
      })
    );

    svg.appendChild(
      el(
        "text",
        {
          x: cardCenterX,
          y: cardTop + 34,
          "text-anchor": "middle",
          class: "summary-card-title",
        },
        `Completed (MW 1–${analysis.playedCount})`
      )
    );

    const marginStr =
      analysis.currentMargin !== null
        ? analysis.currentMargin > 0
          ? `+${analysis.currentMargin} ${ptsWord(analysis.currentMargin)} above line`
          : analysis.currentMargin === 0
            ? "On the line"
            : `${analysis.currentMargin} ${ptsWord(analysis.currentMargin)} below line`
        : "Early season";

    svg.appendChild(
      el(
        "text",
        {
          x: cardCenterX,
          y: cardTop + 59,
          "text-anchor": "middle",
          class: "summary-card-stats tabular",
        },
        `${team.won}W · ${team.drawn}D · ${team.lost}L   (${team.points} pts | ${marginStr})`
      )
    );

    svg.appendChild(
      el("line", {
        x1: cardLeft + 30,
        y1: cardTop + 76,
        x2: cardRight - 30,
        y2: cardTop + 76,
        stroke: "#E2E8F0",
        "stroke-width": 1,
      })
    );

    // Home & Away swatch key inside card
    const homeLabel = `Home – ${team.venue} (${homeRemCount})`;
    const awayLabel = `Away (${awayRemCount})`;
    const showCompactKey = cardW < 340;
    const keyHomeText = showCompactKey ? `Home (${homeRemCount})` : homeLabel;

    const keyY = cardTop + 102;
    const keyGroup = el("g");
    const leftKeyX = cardCenterX - (showCompactKey ? 82 : 148);
    keyGroup.appendChild(
      el("rect", {
        x: leftKeyX,
        y: keyY - 9,
        width: 16,
        height: 11,
        rx: 2.5,
        fill: team.primaryColor,
      })
    );
    keyGroup.appendChild(
      el(
        "text",
        {
          x: leftKeyX + 22,
          y: keyY,
          class: "summary-card-key",
        },
        keyHomeText
      )
    );

    const rightKeyX = cardCenterX + (showCompactKey ? 18 : 66);
    keyGroup.appendChild(
      el("rect", {
        x: rightKeyX,
        y: keyY - 9,
        width: 16,
        height: 11,
        rx: 2.5,
        fill: "#F1F5F9",
        stroke: "#475569",
        "stroke-width": 1.1,
      })
    );
    keyGroup.appendChild(
      el(
        "text",
        {
          x: rightKeyX + 22,
          y: keyY,
          class: "summary-card-key",
        },
        awayLabel
      )
    );
    svg.appendChild(keyGroup);

    svg.appendChild(
      el(
        "text",
        {
          x: cardCenterX,
          y: cardTop + 124,
          "text-anchor": "middle",
          class: "summary-card-hint",
        },
        "Click any fixture pill to cycle W / D / L →"
      )
    );
  }

  // Interactive Fixture Pills for Remaining Matchweeks
  const pillWidth = Math.max(20, Math.min(25, colStep * 0.8));
  const pillTop = fixPanelTop + 4;
  const pillBodyHeight = 122;
  const badgeTop = pillTop + pillBodyHeight + 4;
  const badgeH = 22;

  for (const pt of remainingTimeline) {
    const m = pt.match;
    const cx = xOf(pt.gameNumber);
    const px = cx - pillWidth / 2;
    const isHome = m.isHome;
    const bg = isHome ? team.primaryColor : "#F1F5F9";
    const border = isHome ? team.primaryColor : "#475569";
    const fg = isHome ? team.homeTextColor : "#1E293B";
    const sepColor = isHome ? "rgba(255,255,255,0.45)" : "#CBD5E1";

    const predLabel = pt.prediction
      ? `Predicted ${pt.prediction === "W" ? "Win" : pt.prediction === "D" ? "Draw" : "Loss"}`
      : "No prediction";
    const pillG = el("g", {
      class: `fixture-pill${pt.prediction ? ` is-predicted is-${pt.prediction.toLowerCase()}` : ""}${pt.isAtOrBelowLine ? " is-danger" : ""}`,
      role: "button",
      tabindex: "0",
      "aria-label": `Matchweek ${pt.gameNumber}: ${m.opponentName} (${isHome ? "Home" : "Away"}), ${formatShortDate(m.kickoffTime)}. ${predLabel}. Press Enter or click to cycle W, D, L.`,
    });

    // Main vertical fixture pill
    pillG.appendChild(
      el("rect", {
        x: px,
        y: pillTop,
        width: pillWidth,
        height: pillBodyHeight,
        rx: 5.5,
        fill: bg,
        stroke: border,
        "stroke-width": 1.15,
        class: "fixture-pill-bg",
      })
    );

    // Top H/A marker
    pillG.appendChild(
      el(
        "text",
        {
          x: cx,
          y: pillTop + 14,
          "text-anchor": "middle",
          fill: fg,
          "font-size": 9.5,
          "font-weight": 800,
        },
        isHome ? "H" : "A"
      )
    );

    // Separator line
    pillG.appendChild(
      el("line", {
        x1: px + 4,
        y1: pillTop + 21,
        x2: px + pillWidth - 4,
        y2: pillTop + 21,
        stroke: sepColor,
        "stroke-width": 0.9,
      })
    );

    // Vertical opponent name (rotated -90 deg matching matplotlib reference)
    const oppMidY = pillTop + 24 + (pillBodyHeight - 28) / 2;
    const oppText =
      m.opponentName.length > 14
        ? `${m.opponentName.slice(0, 13)}…`
        : m.opponentName;
    pillG.appendChild(
      el(
        "text",
        {
          x: cx,
          y: oppMidY,
          transform: `rotate(-90 ${cx} ${oppMidY})`,
          "text-anchor": "middle",
          "dominant-baseline": "central",
          fill: fg,
          "font-size": 10.5,
          "font-weight": isHome ? 700 : 600,
        },
        oppText
      )
    );

    // Bottom prediction status chip aligned under the pill
    const chipBg = pt.prediction ? OUTCOME_COLORS[pt.prediction].bg : "#FFFFFF";
    const chipFg = pt.prediction ? OUTCOME_COLORS[pt.prediction].fg : "#94A3B8";
    const chipStroke = pt.prediction
      ? OUTCOME_COLORS[pt.prediction].bg
      : "#CBD5E1";

    pillG.appendChild(
      el("rect", {
        x: px,
        y: badgeTop,
        width: pillWidth,
        height: badgeH,
        rx: 4.5,
        fill: chipBg,
        stroke: chipStroke,
        "stroke-width": 1.15,
        class: "fixture-pred-chip",
      })
    );
    pillG.appendChild(
      el(
        "text",
        {
          x: cx,
          y: badgeTop + badgeH / 2 + 0.5,
          "text-anchor": "middle",
          "dominant-baseline": "central",
          fill: chipFg,
          "font-size": 10.5,
          "font-weight": 800,
        },
        pt.prediction ?? "–"
      )
    );

    // Interactive handlers
    pillG.addEventListener("click", (e) => {
      callbacks.onCycleMatch(m.fixtureId, e.shiftKey);
    });
    pillG.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      callbacks.onCycleMatch(m.fixtureId, true);
    });
    pillG.addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      if (e.key === "Enter") {
        e.preventDefault();
        callbacks.onCycleMatch(m.fixtureId, e.shiftKey);
      } else if (e.key === " ") {
        e.preventDefault();
      } else if (k === "w") {
        e.preventDefault();
        callbacks.onSetMatch(m.fixtureId, "W");
      } else if (k === "d") {
        e.preventDefault();
        callbacks.onSetMatch(m.fixtureId, "D");
      } else if (k === "l") {
        e.preventDefault();
        callbacks.onSetMatch(m.fixtureId, "L");
      } else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") {
        e.preventDefault();
        callbacks.onSetMatch(m.fixtureId, null);
      }
    });
    pillG.addEventListener("keyup", (e) => {
      if (e.key === " ") {
        e.preventDefault();
        callbacks.onCycleMatch(m.fixtureId, e.shiftKey);
      }
    });

    pillG.addEventListener("pointerenter", (e) => {
      hoverLine.setAttribute("x1", String(cx));
      hoverLine.setAttribute("x2", String(cx));
      hoverLine.setAttribute("visibility", "visible");
      callbacks.onHoverPoint(pt, e.clientX, e.clientY);
    });
    pillG.addEventListener("pointermove", (e) => {
      callbacks.onHoverPoint(pt, e.clientX, e.clientY);
    });
    pillG.addEventListener("pointerleave", () => {
      hoverLine.setAttribute("visibility", "hidden");
      callbacks.onHoverPoint(null, 0, 0);
    });

    svg.appendChild(pillG);
  }

  // Bottom X-axis line & ticks (1..38)
  const axisY = fixPanelBottom + 8;
  svg.appendChild(
    el("line", {
      x1: plotLeft,
      y1: axisY,
      x2: plotRight,
      y2: axisY,
      stroke: "#CBD5E1",
      "stroke-width": 1,
    })
  );

  for (let mw = 1; mw <= 38; mw++) {
    const x = xOf(mw);
    svg.appendChild(
      el("line", {
        x1: x,
        y1: axisY,
        x2: x,
        y2: axisY + 5,
        stroke: "#94A3B8",
        "stroke-width": 1,
      })
    );
    svg.appendChild(
      el(
        "text",
        {
          x,
          y: axisY + 18,
          "text-anchor": "middle",
          class: "axis-tick-text tabular",
        },
        String(mw)
      )
    );
  }

  svg.appendChild(
    el(
      "text",
      {
        x: (plotLeft + plotRight) / 2,
        y: axisY + 42,
        "text-anchor": "middle",
        class: "axis-title-text",
      },
      "Matchweek (games played)"
    )
  );

  container.replaceChildren(svg);
}
