# Engineering evidence

## Requirements-to-evidence matrix

| Metric | Accepted baseline bf38c08 | Refinement check |
|---|---|---|
| Code Quality | Vite build and strict TypeScript check passed. Dependency resolution was unlocked. | Locked Vite and TypeScript, clean npm ci, type check and production build. The planner and API share eligibility and rationale rules. |
| Problem Statement Alignment | Household and community flows ran with live CAMS and Gemini. Indoor advice offered smoke reduction or cooking exhaust. | Add portable particle filtration and ventilation guidance linked to EPA. Preserve transport and time for Fewest changes. Separate the modeled outdoor comparison from changes to indoor space and travel. |
| Security | Public main and Vercel edge rate limit verified. Input limits and no-store responses were present. | Audit locked dependencies. Verify allowed output categories and actions on both sides. Recheck anonymous access, request errors and credential patterns. |
| Efficiency | Cached forecast and decisions, coalesced requests and a bounded provider timeout. Two fresh live requests took 1.76 s and 1.54 s. | Keep single attempts and positive caches. Briefly cache failed forecasts, use compact inputs, and cap model thinking and output. Record live timing with observed mode. |
| Testing | 15 automated passes, public API and desktop/mobile browser journeys. | 19 automated passes including unavailable resources, practical priority conflicts, malformed forecasts and model timeout without retries. Check stale and malformed client responses in a browser. |
| Accessibility | Keyboard skip, focus, small screens and print passed. Axe checked the community view. | Check both personas for labels, contrast, keyboard, focus, 320/390 px layouts and print. Verify outdated results cannot be printed. |

## Decisions and risk register

- Preserve the accepted baseline in main history. Complete one owner-approved submission.
- Compare PM₂.₅ on the same regional CAMS grid. Show the modeled outdoor value at each planned time and source. Values are neither indoor measurements nor individual exposure estimates.
- Treat Fewest changes as a fixed time and travel constraint. Let Gemini rank eligible options, with canonical evidence-backed explanations.
- Use only the existing free-tier Gemini key, with one bounded call per uncached scenario. A 429 pauses new requests within the function instance. Vercel applies its separate per-IP edge limit. Project-level Gemini quota and provider availability remain external constraints.
- Fewest-changes transport switching, stale results and malformed client responses were addressed. Independent review also identified rounded forecast differences and overly permissive action categories. The refinement uses the displayed values for the difference and restricts categories and eligibility.
- Gemini 3.8 Flash and 3.1 Flash-Lite previously returned 503. Gemini 3.6 Flash succeeded on the stable API. A community request later reached the timeout and fell back. The refinement lowers thinking to MINIMAL and permits 7.5 seconds per Gemini call. There are no automatic retries.

## Test plan and release checklist

1. Run npm ci, npm audit, npm run typecheck, npm test and npm run build from clean source. Record the exit codes.
2. On the public release run a fixed household plan and a flexible community plan with real forecasts and Gemini. Exercise the fallback, invalid inputs and malformed responses without repeated live model calls. Check keyboard navigation, 320/390 px widths and print. Keep test-fixture outcomes distinct from live provider evidence.
3. Verify the public repository has only main, source and lockfile are complete, history is under 10 MB and credentials are absent. Match the published source to production.
4. Record the final deployment, capture the exact version in the demo, and verify anonymous video playback and LinkedIn access. Collect owner final approval before the single portal submission.

## Evidence recorded during refinement

- Baseline dependency audit exited 1 against Vite 8.1.4. Vite 8.4.0 with a verified lockfile passed clean npm ci and npm audit with zero reported vulnerabilities.
- Client and API type checks passed. All 19 Node tests passed. The independent reviewer reproduced the 19 passes and the two client-side findings were corrected.
- Staging Chromium checked the household at 1366 px and community at 390 px, including keyboard skip navigation, result focus, print rendering and stale-result clearing. Axe reported zero WCAG-tagged violations on both tested views. A 320 px malformed-response case rendered an explicit local fallback without overflow.
- Live model, anonymous release access and browser checks are verified separately against the final deployment. Fixture tests do not stand in for provider evidence.

## Final production evidence

- Independently reviewed application source and regression suite before publish. The public application was served from the same tree as GitHub main at `8201e78` during the live verification. This evidence-only update does not alter the application.
- A clean install from the committed lockfile completed successfully. npm audit found zero vulnerabilities at the time of the run. Both TypeScript targets and the Vite build passed. All 19 Node tests passed.
- Anonymous Chromium used the demo inputs with live CAMS forecasts and Gemini 3.6 Flash. The Noida household at 1366 px kept its 07:00 IST pickup and private car, and received the filtration action. The Gurugram community at 390 px compared its 09:00 IST sports session with a lower modeled hour and received the filtration action. Observed browser response times were 2,474 ms and 903 ms. This was one check per persona, not an availability or latency benchmark.
- Both views passed keyboard skip, result focus, print, no-overflow, stale-plan clearing and automated axe checks. The malformed-response test at 320 px used an intercepted fixture and verified a labelled local fallback.
- An anonymous Git clone verified a single main branch, complete source and a 39.43 KiB compressed history before this evidence-only update. The accepted baseline is an ancestor of main. Historical tracked-file scans found no matching credential patterns. The active Vercel rule remains eight requests per IP per 60 seconds on POST /api/plan.
- The completed script and copy are ready. Video playback, LinkedIn visibility, owner final approval and the single competition submission are separate owner-facing release gates.

## Modelled US AQI overview

The recoverable baseline is public commit 533bd1e. The only product change adds a per-location current conditions card. One Open-Meteo CAMS request now includes both current fields and the original hourly PM₂.₅ series. A Noida provider check returned HTTP 200, US AQI 247, PM₂.₅ 229.6 µg/m³, a UNIX valid time and 72 valid hourly forecast points. Values are regional model estimates. The UI links separately to the official CPCB station dashboard.

| Metric | Evidence for this change |
|---|---|
| Code Quality | Clean npm ci, TypeScript, Vite build and Git whitespace checks passed. Shared normalization keeps current fields separate from planning data. |
| Problem Statement Alignment | Production browser runs for Noida household and Gurugram community showed the selected location, US AQI category text, current modelled PM₂.₅, source and both timestamps. Hourly PM₂.₅ comparisons and both Gemini workflows still completed. |
| Security | npm audit reported zero vulnerabilities. Both live API responses were no-store. The existing Vercel edge limit of eight requests per IP per minute was rechecked. No credential or dependency changes were made. |
| Efficiency | Current data travels in the existing cached forecast request. The Gemini prompt and request count are unchanged. Observed browser request times were 1,955 ms and 936 ms in two individual checks. |
| Testing | All 22 tests passed. New cases cover AirNow band edges, malformed or missing current fields, intact hourly planning and the single coalesced provider request. A 320 px browser run with an intercepted malformed AQI field preserved PM₂.₅ and the complete plan. |
| Accessibility | The two production views at 1366 px and 390 px passed keyboard, result focus, no-overflow and print checks. Axe reported zero violations in the tested views. Categories appear as text. |

These measurements and timings are test observations. Fresh forecasts, current values and response times vary.
