# Engineering evidence

## Requirements and acceptance

| Requirement | Evidence to capture | Release condition |
|---|---|---|
| Code Quality | TypeScript check, Vite build and independent code review | Shared validated contracts and working hosted handler |
| Problem Statement Alignment | Fixed household pickup and flexible community session | Local forecast, lifestyle decisions, indoor guidance, sustainable transport and distinct causal impacts |
| Security | Bounded input tests, secret scan and deployed rate-limit check | No committed credentials, repeat requests controlled, safe failures |
| Efficiency | Forecast cache/coalescing and deployed response timing | Bounded provider calls and usable timeout behaviour |
| Testing | Node assertions and real deployment journeys | Run both personas, positive and negative API/model paths |
| Accessibility | Keyboard, narrow layout, print, labelled controls and announced status | Complete both journeys with readable results and control labels |
| Submission | Remote branch and size, anonymous URLs and version-matched recording | Owner accepts MVP and approves the single final entry |

## Decisions

- Preserve fixed commitments and surface one feasible action in each impact category.
- Use regional PM₂.₅ with provenance. Avoid claims about street-level conditions and numerical benefits.
- Validate model choices against server-generated candidates, render sourced text and supply deterministic fallbacks.
- Release one submission after independent evaluation and owner approval.

## Risks and defects

- Shared forecast cells limit location differentiation. Surface grid coordinates and disclose coverage.
- Forecast and Gemini uptime and quota are external. Bound timeouts and label fallback behaviour.
- Initial deployment served UI but failed the API with `ERR_MODULE_NOT_FOUND`. Deployment verification must exercise the actual route.
- The app's local limiter is per instance. The project-level rate-limit configuration is checked independently.

## Test and release checklist

Run types, build and unit/integration suite. Exercise forecast availability, forecast failure, valid and invalid model output, fixed and flexible schedules, request errors and the edge limiter. Verify from an anonymous browser. Record the exact deployment and repository commit, check a single main branch and size, inspect for secrets, prepare the demo and LinkedIn link, and have the owner review and submit.

## Executed checks

| Check | Result |
|---|---|
| TypeScript 5.9.3, client and API | Passed |
| Node unit and integration suite | 15 passed, including invalid model output, duplicate-request coalescing and the expired alternative regression |
| Independent six-metric review | Found hosted API packaging error and decision cache expiry defect. Both fixes are in the release candidate |
| Hosted request verification | Both profiles returned 200 with live Open-Meteo data. Fixed household slot stayed fixed. Flexible community case received a valid alternate window. Measured 559 ms and 208 ms in the tested rules-based run |
| Hosted negative requests | Invalid profile returned 400, cross-site request returned 403, and Vercel denied repeat POSTs after the configured threshold |
| Remaining release verification | Live Gemini with the configured key, final deployment smoke, keyboard/mobile/print review, public GitHub evidence, video playback and LinkedIn accessibility |

Production smoke used real forecasts and rules-based mode because Gemini credentials were absent at the time. Test fixtures exercise the AI response contract and do not establish live inference.
