# EddyLine — Whitewater Kayaking Rivers & Creeks

Live whitewater river and creek conditions tracker built with Next.js (TypeScript) and packaged in a multi-stage Docker container.

## Features

- **Live Flow Rates & 48-Hour Hydrographs**: Pulls real-time discharge (CFS) and stage height (ft) across 50 curated US rivers and creeks (including 28 in California across Pacific Northwest, Southeast, Rockies, California, and Northeast) via the USGS Water Data API, plus support for adding any custom 8-digit USGS gauge.
- **Predictive Flow Trends & 10-Year Historical Context**: Computes 24h/48h trend projections on every card and table row, plus a 72-hour forecast curve with confidence band, seasonal percentile rank, and 12-month historical runnability profile in the detail drawer by blending recent USGS momentum, 10-year historical daily recession rates, and Open-Meteo precipitation.
- **Local Weather & 3-Day Forecast**: Fetches live temperature, wind speed, precipitation probability, and 3-day outlooks for each waterway via Open-Meteo.
- **Driving Distance & Time**: Calculates road distances and travel times via OSRM from any US city, state, ZIP code, or browser GPS location (with automatic road-factor fallback).
- **Whitewater Class Levels & Filtering**: Filter by region, river vs. creek, class level (I–V), flow runnability (Optimal / Runnable), search terms, and saved favorites; switch between Cards and Compact Table views.
- **Dark & Light Mode**: Flash-free dark theme by default with a persistent light/dark mode toggle.
- **Version Tracking**: Version number is sourced from `package.json`, displayed in the header/footer, and exposed at `GET /api/health`.
- **Docker Ready**: Lean multi-stage `node:22-alpine` container using Next.js standalone output and a built-in container healthcheck.

## Run with Docker

```bash
docker compose up --build
```

Or build and run directly:

```bash
docker build -t eddyline-kayak-app .
docker run --rm -p 3001:3001 eddyline-kayak-app
```

Open `http://localhost:3001` (health check at `http://localhost:3001/api/health`).

## Local Development

```bash
npm install
npm run dev
```

## Updating the Version Number

Bump `"version"` in `package.json` (or run `npm version patch|minor|major`). Both the UI badges and `/api/health` update automatically on the next build.
