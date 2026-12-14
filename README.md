# Premier League Relegation Point of No Return

An interactive web app comparing every 2026–27 Premier League club's cumulative points trajectory against the **historical point of no return** (1 point below the lowest cumulative total of any surviving team across the 31 completed 38-game Premier League seasons since 1995–96).

Original idea and chart inspiration by [u/markiiitu on r/soccer](https://www.reddit.com/r/soccer/comments/1ybefyq/how_close_is_manchester_united_to_a_relegation_no/).

## Features

- **All 20 Premier League clubs** selectable from the header dropdown or standings table.
- **Interactive W / D / L match predictor** — click any x-aligned fixture pill directly under the chart or use the fixture cards below to project remaining matches and watch the cumulative points curve and safety verdict update live.
- **Quick scenarios** — test *Min to survive*, *Current pace*, *Home W / Away L*, *Home W / Away D*, or *All W/D/L* in one click.
- **Shareable scenarios** — predictions persist in `localStorage` and encode cleanly into the URL (`?team=man-utd&p=LDWW...`).
- **Automated live data updates** — `scripts/fetch-data.ts` fetches live standings, scores, and fixtures from the public Fantasy Premier League API (no API key required), wired into a GitHub Actions workflow for scheduled daily/post-matchday updates and automatic GitHub Pages deploys.

## Local Development

Requires [Bun](https://bun.sh/).

```bash
# Run local dev server (http://localhost:4173)
bun run dev

# Refresh live Premier League results & fixtures
bun run update-data

# Build minified static bundle into dist/
bun run build

# Preview production dist/ bundle locally
bun run preview
```

## Deploying to GitHub Pages

1. Push this repository to GitHub on branch `main`.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The included workflow (`.github/workflows/update-and-deploy.yml`) will automatically refresh `src/data/season.json` on schedule (18:30 UTC Sat/Sun and 22:30 UTC daily), commit only when results or fixtures change, bundle `dist/` with Bun, and deploy to GitHub Pages.
