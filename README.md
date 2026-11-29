# Delhi NCR Smog Routine Planner

A Challenge 6 Urban Air Quality Assistant for households and community organisers. Compare an upcoming routine with feasible alternatives for outdoor exposure, indoor particle sources and private-vehicle emissions.

## Use it

1. Choose Household or Community, a supported NCR location, and an activity.
2. Set its planned time, flexibility, current travel mode and available alternatives.
3. Select a priority. Review the original and suggested routines, forecast provenance and the impact of each action.
4. Print or save the plan if you need to share it. Confirm travel and venue availability independently.

School pickup and drop-off hold the planned time. Fewest changes preserves the original time and mode of travel. Select available filtration or externally vented cooking exhaust to incorporate it into the options. Changes to the form clear the previous result before it can be printed as an updated plan. The community view supports venue changes and a participant handoff. Labels distinguish Gemini-assisted results from rules-based results.

## Architecture

- Vite and TypeScript render an accessible, responsive interface and share the planning rules with a single Vercel Node handler.
- The API validates enumerated inputs and fetches regional CAMS PM₂.₅ data from Open-Meteo. Forecast requests for the same location share a 15-minute per-instance cache.
- The planner builds feasible action candidates and compares upcoming hours within the user's flexibility. The model receives the selected scenario, forecast comparison and eligible actions. Gemini 3.6 Flash ranks options and returns one action per category plus a rationale ID. The server validates IDs, categories and rationale, then renders evidence-backed explanations.
- A missing forecast removes timed comparisons. A missing, malformed or slow model response produces a labeled rules-based plan. A failed API request offers a local plan without a forecast.
- Requests contain selected city, activity, time and preferences. The app has no accounts, precise user coordinates or database. Forecast fetches use city-centre coordinates. The API rejects cross-site browser requests, bounds request bodies and timeouts, and includes a per-instance limiter. Identical planning requests share a validated model decision within the forecast refresh window. The model makes one bounded request per uncached scenario. An upstream 429 pauses model calls for 60 seconds within that instance. There are no automatic retries. Configure an edge rate limit and provider quota before a public deployment.

## Run and verify

Requires Node.js 24 and npm.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run dev
```

Vite serves the interface. The local Vite server alone does not run the API. Use Vercel's local development command for the full integration, or deploy to Vercel and test the public URL. Set `GEMINI_API_KEY` privately for direct Gemini Developer API access. Set `GEMINI_MODEL` to override `gemini-3.6-flash`. Never commit a key or place it in a browser-facing variable.

## Data and interpretation

The overview shows Open-Meteo’s current modelled US AQI and PM₂.₅, with valid and retrieval times. It requests both current fields alongside the hourly PM₂.₅ series in the existing CAMS request. Text categories use [AirNow US AQI bands](https://www.airnow.gov/aqi/aqi-basics/). The overview presents regional model estimates. For monitoring-station information or Indian AQI, use the [official CPCB dashboard](https://airquality.cpcb.gov.in/AQI_India/). Missing current readings do not disable the hourly routine comparison, and AQI is not passed into Gemini.

- [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api), with [CAMS global atmospheric composition forecasts](https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts). The underlying global model grid is about 45 km. Adjacent cities may share a grid cell. Hourly API points are interpolated to IST whole hours. We compare times only from the same series, with a 5 µg/m³ minimum difference as a presentation heuristic. It has no clinical meaning. Retrieval time is when the app fetched the forecast and does not represent issue time.
- [EPA air cleaner guide](https://www.epa.gov/indoor-air-quality-iaq/guide-air-cleaners-home) and [outdoor ventilation considerations](https://www.epa.gov/indoor-air-quality-iaq/biological-contaminants-and-indoor-air-quality).
- [EPA particle pollution guidance](https://www.epa.gov/pmcourse/frequent-questions-about-particle-pollution), [indoor particle sources](https://www.epa.gov/indoor-air-quality-iaq/sources-indoor-particulate-matter-pm) and [transportation choices](https://www.epa.gov/transportation-air-pollution-and-climate-change/what-you-can-do-reduce-pollution-vehicles-and).
- PM₂.₅ is shown as outdoor modelled concentration. The app does not compute regulatory AQI, indoor readings, personal exposure, health outcomes or avoided emission totals. Compare travel candidates against an actual replaced trip.

## GenAI usage

ChatGPT Codex assisted implementation, test design and review. Runtime Gemini Flash is used to assemble a feasible plan from validated options and rank it under the selected constraints. Model-generated numeric data and free-form factual claims are excluded from the response contract.
