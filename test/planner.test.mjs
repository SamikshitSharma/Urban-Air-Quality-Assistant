import test from "node:test";
import assert from "node:assert/strict";
import { availableTimes, eligibleChoices, fallbackDecision, makePlan, parseProfile, validateDecision } from "../src/planner.ts";
import { POST as handler, normalizeForecast } from "../api/plan.ts";

const now = Date.UTC(2026, 10, 29, 12);
const hour = 3600000;
const time = availableTimes(now)[0] + 2 * hour;
const base = { persona: "household", place: "noida", activity: "school", time, flex: 0,
  travel: "car", transit: true, shared: true, indoor: false, exhaust: false, priority: "exposure" };
const forecast = { fetchedAt: now, grid: [28.4, 77.2], points: [
  { at: time - hour, pm: 59 }, { at: time, pm: 100 }, { at: time + hour, pm: 78 },
  { at: time + 2 * hour, pm: 45 }, { at: time + 7 * hour, pm: 20 },
] };

test("fixed pickup never moves even when a lower forecast exists", () => {
  const plan = makePlan(base, forecast, now);
  assert.equal(plan.alternative, null);
  assert.equal(plan.baseline.pm, 100);
  assert.match(plan.candidates.find(x => x.id === "shorten").title, /pickup fixed/);
  assert.ok(plan.candidates.some(x => x.id === "transit"));
});
test("community comparison chooses a lower in-window forecast and respects available venue", () => {
  const profile = { ...base, persona: "community", activity: "sports", flex: 3, indoor: true, exhaust: true };
  const plan = makePlan(profile, forecast, now);
  assert.equal(plan.alternative.at, time + 2 * hour);
  assert.ok(plan.candidates.some(x => x.id === "move-inside"));
  assert.ok(plan.candidates.some(x => x.id === "exhaust"));
});
test("past times, invalid cities and incompatible personas fail validation", () => {
  assert.equal(parseProfile(base, now)?.place, "noida");
  for (const patch of [{ time: now - hour }, { place: "constructor" },
    { persona: "community" }, { transit: "true" }, { flex: 3 }, { time: time + 1 }])
    assert.equal(parseProfile({ ...base, ...patch }, now), null);
});
test("available times respect IST hourly boundaries and skip near-expiry times", () => {
  const times = availableTimes(now);
  assert.equal(times.length, 18);
  assert.ok(times.every(at => (at + 19800000) % hour === 0 && at > now));
});
test("small forecast differences do not trigger a timing change", () => {
  const plan = makePlan({ ...base, activity: "errands", flex: 3 }, {
    ...forecast, points: [{ at: time, pm: 100 }, { at: time + hour, pm: 97 }],
  }, now);
  assert.equal(plan.alternative, null);
});
test("missing forecast never produces a time recommendation", () => {
  const plan = makePlan({ ...base, activity: "errands", flex: 3 }, null, now);
  assert.equal(plan.baseline, null);
  assert.equal(plan.alternative, null);
  assert.ok(!plan.candidates.some(x => x.id === "reschedule"));
});
test("disabled transport and indoor resource options cannot enter the plan", () => {
  const { candidates } = makePlan({ ...base, transit: false, shared: false }, forecast, now);
  assert.ok(!candidates.some(x => ["transit", "shared", "move-inside", "exhaust"].includes(x.id)));
});
test("decision validator rejects unknown actions, duplicates, unsupported claims and mismatched rationale", () => {
  const { candidates } = makePlan(base, forecast, now);
  const good = { actions: ["transit", "shorten", "indoor-sources"], lead: "transit", rationale: "available-transport" };
  assert.deepEqual(validateDecision(good, candidates), good);
  for (const patch of [{ actions: ["transit", "transit", "indoor-sources"] },
    { actions: ["transit", "shorten", "fabricated"] }, { lead: "shorten" },
    { rationale: "compare-time" }, { statement: "Safe and certified" }])
    assert.equal(validateDecision({ ...good, ...patch }, candidates), null);
});
test("fallback covers each consequence category and follows emissions priority", () => {
  const profile = { ...base, priority: "emissions" };
  const { candidates } = makePlan(profile, forecast, now);
  const decision = fallbackDecision(profile, candidates);
  assert.equal(decision.lead, "transit");
  assert.deepEqual(validateDecision(decision, candidates), decision);
});
test("forecast normalization requires two valid PM₂.₅ samples and labels interpolation", () => {
  const data = { latitude: 28.4, longitude: 77.2, hourly_units: { pm2_5: "μg/m³" },
    hourly: { time: [now / 1000, (now + hour) / 1000, (now + 2 * hour) / 1000], pm2_5: [50, 100, null] } };
  assert.deepEqual(normalizeForecast(data, now)?.points, [{ at: now + hour / 2, pm: 75 }]);
  assert.equal(normalizeForecast({ ...data, hourly_units: { pm2_5: "ppm" } }, now), null);
});
test("invalid content, cross-site requests and oversized bodies produce safe errors", async () => {
  const endpoint = "https://local.test/api/plan";
  assert.equal((await handler(new Request(endpoint))).status, 405);
  assert.equal((await handler(new Request(endpoint, { method: "POST", body: "x" }))).status, 415);
  const request = (body, site) => new Request(endpoint, { method: "POST", body,
    headers: { "Content-Type": "application/json", "sec-fetch-site": site ?? "same-origin" } });
  assert.equal((await handler(request("{}", "cross-site"))).status, 403);
  assert.equal((await handler(request("x".repeat(2050)))).status, 400);
  assert.equal((await handler(request("{}"))).status, 400);
});
test("service provider outage produces a usable labelled fallback", async t => {
  const realNow = Date.now();
  t.mock.method(globalThis, "fetch", async () => { throw new Error("upstream unavailable"); });
  const profile = { ...base, place: "gurugram", time: availableTimes(realNow)[0] };
  const response = await handler(new Request("https://local.test/api/plan", { method: "POST", body: JSON.stringify(profile),
    headers: { "Content-Type": "application/json" } }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.mode, "rules");
  assert.equal(body.forecast, null);
  assert.equal(body.plan.alternative, null);
  assert.equal(body.decision.actions.length, 3);
});
test("local limiter bounds repeated requests within an instance", async () => {
  for (let i = 0; i < 9; i++) {
    const response = await handler(new Request("https://local.test/api/plan", { method: "POST", body: "{}",
      headers: { "Content-Type": "application/json", "x-vercel-forwarded-for": "192.0.2.10" } }));
    assert.equal(response.status, i < 8 ? 400 : 429);
  }
});

test("direct model integration adopts validated output and coalesces identical requests", async t => {
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "unit-test-fixture";
  t.after(() => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  let forecasts = 0;
  let inferences = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).startsWith("https://air-quality-api.open-meteo.com/")) {
      forecasts++;
      const at = Math.floor(Date.now() / hour) * 3600;
      return Response.json({ latitude: 28.4, longitude: 77.2, hourly_units: { pm2_5: "μg/m³" },
        hourly: { time: Array.from({ length: 12 }, (_, i) => at + i * 3600),
          pm2_5: Array.from({ length: 12 }, (_, i) => 110 - i * 5) } });
    }
    inferences++;
    assert.equal(init.headers["x-goog-api-key"], "unit-test-fixture");
    assert.ok(!String(url).includes("unit-test-fixture"));
    const input = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
    assert.equal(input.scenario.place, "faridabad");
    assert.ok(input.forecast.original?.pm > 0);
    const output = input.scenario.priority === "exposure"
      ? { actions: ["shorten", "indoor-sources", "shared"], lead: "shorten", rationale: "preserve-time" }
      : { actions: ["unsupported", "indoor-sources", "shared"], lead: "unsupported", rationale: "compare-time" };
    return Response.json({ candidates: [{ finishReason: "STOP",
      content: { parts: [{ text: JSON.stringify(output) }] } }] });
  });
  const realNow = Date.now();
  const profile = { ...base, place: "faridabad", time: availableTimes(realNow)[0] };
  const ask = async patch => {
    const response = await handler(new Request("https://local.test/api/plan", { method: "POST",
      body: JSON.stringify({ ...profile, ...patch }),
      headers: { "Content-Type": "application/json", "x-vercel-forwarded-for": "192.0.2.11" } }));
    assert.equal(response.status, 200);
    return response.json();
  };
  const both = await Promise.all([ask({}), ask({})]);
  assert.ok(both.every(result => result.mode === "gemini" && result.decision.actions.includes("shared")));
  assert.equal(inferences, 1);
  assert.equal(forecasts, 1);
  const fallback = await ask({ priority: "emissions" });
  assert.equal(fallback.mode, "rules");
  assert.ok(!fallback.decision.actions.includes("unsupported"));
  assert.equal(inferences, 2);
});

test("an elapsed forecast option invalidates the cached model decision", async t => {
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "unit-test-fixture";
  t.after(() => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  const wholeHour = Math.floor(Date.UTC(2026, 10, 29, 22) / hour) * hour;
  const alternative = wholeHour + hour / 2;
  let clock = alternative - 2 * 60000;
  t.mock.method(Date, "now", () => clock);
  let inferences = 0;
  t.mock.method(globalThis, "fetch", async url => {
    if (String(url).startsWith("https://air-quality-api.open-meteo.com/")) {
      return Response.json({ latitude: 28.4, longitude: 77.2, hourly_units: { pm2_5: "μg/m³" },
        hourly: { time: Array.from({ length: 6 }, (_, i) => wholeHour / 1000 + i * 3600),
          pm2_5: [10, 20, 180, 190, 200, 210] } });
    }
    inferences++;
    const outside = inferences === 1 ? "reschedule" : "shorten";
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
      actions: [outside, "indoor-sources", "combine"], lead: outside,
      rationale: outside === "reschedule" ? "compare-time" : "preserve-time",
    }) }] } }] });
  });
  const scenario = { ...base, place: "ghaziabad", activity: "errands", time: alternative + hour, flex: 3 };
  const request = () => new Request("https://local.test/api/plan", { method: "POST", body: JSON.stringify(scenario),
    headers: { "Content-Type": "application/json", "x-vercel-forwarded-for": "192.0.2.12" } });
  assert.equal((await (await handler(request())).json()).decision.lead, "reschedule");
  clock = alternative + 2 * 60000;
  const result = await (await handler(request())).json();
  assert.equal(result.mode, "gemini");
  assert.equal(result.decision.lead, "shorten");
  assert.equal(inferences, 2);
});

test("fewest changes preserves time and transport with conflicting available alternatives", () => {
  const profile = { ...base, activity: "errands", flex: 3, priority: "practicality", filtration: true };
  const plan = makePlan(profile, forecast, now);
  assert.ok(plan.alternative);
  assert.ok(plan.candidates.some(x => x.id === "transit"));
  const choices = eligibleChoices(profile, plan.candidates);
  assert.ok(!choices.some(x => ["reschedule", "transit", "shared", "combine"].includes(x.id)));
  const decision = fallbackDecision(profile, plan.candidates);
  assert.deepEqual(decision.actions, ["shorten", "filter", "keep-travel"]);
  assert.deepEqual(validateDecision(decision, choices), decision);
  assert.equal(validateDecision({ actions: ["shorten", "filter", "transit"],
    lead: "shorten", rationale: "preserve-time" }, choices), null);
  assert.match(plan.candidates.find(x => x.id === "keep-travel").impact, /emissions unchanged/);
});

test("indoor advice responds to resources and stays available without equipment", () => {
  const profile = { ...base, filtration: true, exhaust: true, persona: "community", activity: "sports" };
  const equipped = makePlan(profile, null, now);
  assert.ok(equipped.candidates.some(x => x.id === "filter" && x.source === "filtration"));
  assert.ok(equipped.candidates.some(x => x.id === "exhaust"));
  const unequipped = makePlan({ ...profile, filtration: false, exhaust: false }, null, now);
  assert.deepEqual(unequipped.candidates.filter(x => x.category === "Indoor particles").map(x => x.id), ["indoor-sources"]);
  assert.equal(parseProfile({ ...base, filtration: "yes" }, now), null);
  assert.equal(parseProfile(base, now)?.filtration, false);
});

test("malformed or incomplete forecast data never yields a fabricated point", () => {
  const units = { pm2_5: "μg/m³" };
  const metadata = { latitude: 28.4, longitude: 77.2, hourly_units: units };
  for (const timesAndValues of [
    { time: [now / 1000, now / 1000 + 3600], pm2_5: [65] },
    { time: [now / 1000, now / 1000 + 3600], pm2_5: [65, -1] },
    { time: [now / 1000, now / 1000 + 7200], pm2_5: [65, 20] },
    { time: [now / 1000, now / 1000 + 3600], pm2_5: [65, "20"] },
  ]) assert.equal(normalizeForecast({ ...metadata, hourly: timesAndValues }, now), null);
});

test("a timed-out Gemini response produces a labeled fallback without retries", async t => {
  const prior = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "unit-test-fixture";
  t.after(() => {
    if (prior === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prior;
  });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async url => {
    if (String(url).includes("open-meteo.com")) return Response.json({ hourly: {} });
    calls++;
    throw new DOMException("Fixture timeout", "TimeoutError");
  });
  const body = { ...base, place: "delhi", activity: "errands", time: availableTimes(Date.now())[0], priority: "practicality" };
  const run = () => handler(new Request("https://local.test/api/plan", {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", "x-vercel-forwarded-for": "192.0.2.13" },
  }));
  const result = await (await run()).json();
  assert.equal(result.mode, "rules");
  assert.equal(result.forecast, null);
  assert.ok(result.decision.actions.includes("keep-travel"));
  assert.equal((await (await run()).json()).mode, "rules");
  assert.equal(calls, 1);
});
