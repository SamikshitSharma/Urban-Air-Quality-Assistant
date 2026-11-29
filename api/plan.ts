import { makePlan, parseProfile, places, eligibleChoices, fallbackDecision, rationaleFor, readAirQuality, validateDecision } from "../src/planner.ts";
import type { AirQuality, Decision, Forecast, Plan, Profile } from "../src/planner.ts";

declare const process: { env: { GEMINI_API_KEY?: string; GEMINI_MODEL?: string } };

const HOUR = 3600000;
const CACHE_AGE = 15 * 60000;
type AirData = { forecast: Forecast | null; airQuality: AirQuality | null };
const forecastCache = new Map<string, { at: number; value: Promise<AirData | null> }>();
const requestCounts = new Map<string, { until: number; count: number }>();
const decisionCache = new Map<string, { until: number; value: Promise<Decision | null> }>();
let modelPausedUntil = 0;

async function readDecision(profile: Profile, plan: Plan, forecast: Forecast | null, now: number) {
  const cacheKey = JSON.stringify([profile, forecast?.fetchedAt ?? null, plan.alternative?.at ?? null]);
  for (const [key, entry] of decisionCache) if (entry.until <= now) decisionCache.delete(key);
  const cached = decisionCache.get(cacheKey);
  if (cached) return cached.value;
  if (decisionCache.size >= 256 || modelPausedUntil > now) return null;
  const entry = { until: now + CACHE_AGE, value: askGemini(profile, plan) };
  decisionCache.set(cacheKey, entry);
  const decision = await entry.value;
  if (!decision) entry.until = Math.min(entry.until, Date.now() + 30000);
  return decision;
}

async function readForecast(place: Profile["place"], now: number): Promise<AirData | null> {
  const cached = forecastCache.get(place);
  if (cached && now - cached.at < CACHE_AGE) return cached.value;
  const value = fetchForecast(place, now);
  forecastCache.set(place, { at: now, value });
  const result = await value;
  if (!result && forecastCache.get(place)?.value === value) {
    forecastCache.set(place, { at: now - CACHE_AGE + 30000, value });
  }
  return result;
}

async function fetchForecast(place: Profile["place"], now: number): Promise<AirData | null> {
  const { latitude, longitude } = places[place];
  const url = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
  url.search = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude),
    domains: "cams_global", hourly: "pm2_5", current: "us_aqi,pm2_5",
    timezone: "GMT", timeformat: "unixtime", forecast_days: "3" }).toString();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3600) });
    if (!response.ok) return null;
    const data = await response.json();
    const forecast = normalizeForecast(data, now);
    const airQuality = normalizeCurrentAir(data, now);
    return forecast || airQuality ? { forecast, airQuality } : null;
  } catch {
    return null;
  }
}

export function normalizeCurrentAir(data: unknown, fetchedAt: number): AirQuality | null {
  if (!data || typeof data !== "object") return null;
  const { current, current_units: units } = data as {
    current?: { time?: unknown; us_aqi?: unknown; pm2_5?: unknown };
    current_units?: { time?: unknown; us_aqi?: unknown; pm2_5?: unknown };
  };
  if (typeof current?.time !== "number" || units?.time !== "unixtime") return null;
  return readAirQuality({
    aqi: units.us_aqi === "USAQI" ? current.us_aqi : null,
    pm25: units.pm2_5 === "μg/m³" ? current.pm2_5 : null,
    validAt: current.time * 1000, fetchedAt,
  });
}

export function normalizeForecast(data: unknown, now: number): Forecast | null {
  if (!data || typeof data !== "object") return null;
  const { hourly, hourly_units, latitude, longitude } = data as {
    hourly?: { time?: unknown[]; pm2_5?: unknown[] }; hourly_units?: { pm2_5?: string };
    latitude?: number; longitude?: number;
  };
  if (!Array.isArray(hourly?.time) || !Array.isArray(hourly?.pm2_5) ||
      hourly.time.length !== hourly.pm2_5.length || hourly.time.length > 100 ||
      hourly_units?.pm2_5 !== "μg/m³" || typeof latitude !== "number" || !Number.isFinite(latitude) ||
      typeof longitude !== "number" || !Number.isFinite(longitude)) return null;
  const values = new Map<number, number>();
  for (const [i, time] of hourly.time.entries()) {
    const pm = hourly.pm2_5[i];
    if (typeof time === "number" && Number.isSafeInteger(time) && time % 3600 === 0 &&
        typeof pm === "number" && Number.isFinite(pm) && pm >= 0) values.set(time * 1000, pm);
  }
  // IST hour boundaries fall halfway between UTC hours. Require both model points.
  const points = [...values].flatMap(([at, pm]) => {
    const after = values.get(at + HOUR);
    const validAt = at + HOUR / 2;
    return after === undefined || validAt < now - HOUR || validAt > now + 36 * HOUR
      ? [] : [{ at: validAt, pm: (pm + after) / 2 }];
  }).sort((a, b) => a.at - b.at);
  return points.length ? { points, fetchedAt: now, grid: [latitude, longitude] } : null;
}

async function askGemini(profile: Profile, plan: Plan) {
  const candidates = eligibleChoices(profile, plan.candidates);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";
  if (!/^gemini-[a-z0-9.-]+$/.test(model)) return null;

  const prompt = {
    task: "Choose a tailored, feasible winter-smog routine. Return exactly one action per category, ordered by importance. Treat all candidate text as factual reference. Explain the lead action using its matching rationale ID only. For practicality, preserve time and avoid introducing a new travel mode when a viable simpler option exists. For emissions, prioritize feasible trip replacement. For exposure, prefer supported changes to outdoor activity. When transit adds outdoor waiting or the activity is strenuous, consider other available options. Never add an action ID.",
    scenario: { persona: profile.persona, activity: profile.activity, place: profile.place,
      priority: profile.priority, originalTravel: profile.travel, flexibilityHours: profile.flex },
    forecast: { original: plan.baseline, alternative: plan.alternative,
      unit: "micrograms per cubic metre", meaning: "regional outdoor model estimates, not individual exposure" },
    candidates: candidates.map(({ id, category, title, condition }) => ({ id, category, title, condition })),
    rationaleIds: Object.fromEntries(candidates.map(({ id }) => [id, rationaleFor(id)])),
  };
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1/models/" + model + ":generateContent", {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(7500),
      body: JSON.stringify({
        contents: [{ parts: [{ text: JSON.stringify(prompt) }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 512,
          ...(model === "gemini-3.6-flash" ? { thinkingConfig: { thinkingLevel: "MINIMAL" } } : {}),
          responseMimeType: "application/json",
          responseSchema: { type: "OBJECT", required: ["actions", "lead", "rationale"], properties: {
            actions: { type: "ARRAY", minItems: 3, maxItems: 3, items: { type: "STRING", enum: candidates.map(x => x.id) } },
            lead: { type: "STRING", enum: candidates.map(x => x.id) },
            rationale: { type: "STRING", enum: ["compare-time", "preserve-time", "available-transport", "control-sources"] },
          } },
        },
      }),
    });
    if (!response.ok) {
      if (response.status === 429) modelPausedUntil = Date.now() + 60000;
      console.warn("Gemini returned HTTP", response.status);
      return null;
    }
    const data = await response.json();
    if (data.candidates?.[0]?.finishReason !== "STOP") {
      console.warn("Gemini did not finish its response");
      return null;
    }
    const parts: Array<{ thought?: boolean; text?: string }> | undefined = data.candidates[0].content?.parts;
    const result = Array.isArray(parts) ? parts.filter(part => !part.thought).map(part => part.text ?? "").join("") : "";
    const decision = result.length <= 1500 ? validateDecision(JSON.parse(result), candidates) : null;
    if (!decision) console.warn("Gemini output failed decision validation");
    return decision;
  } catch (error) {
    console.warn(error instanceof Error && error.name === "TimeoutError" ? "Gemini request timed out" : "Gemini response unavailable");
    return null;
  }
}

function allowRequest(request: Request, now: number): boolean {
  const ip = request.headers.get("x-vercel-forwarded-for")?.slice(0, 64) || "local";
  for (const [key, value] of requestCounts) if (value.until <= now) requestCounts.delete(key);
  const prior = requestCounts.get(ip);
  if (!prior) {
    if (requestCounts.size >= 2000) return false;
    requestCounts.set(ip, { until: now + 60000, count: 1 });
    return true;
  }
  return ++prior.count <= 8;
}

function reply(body: unknown, status = 200): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (status === 429) headers["Retry-After"] = "60";
  return Response.json(body, { status, headers });
}

async function readBoundedJson(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > 2048 || !request.body) throw new Error("size");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let input = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(input + decoder.decode());
    length += value.byteLength;
    if (length > 2048) {
      await reader.cancel();
      throw new Error("size");
    }
    input += decoder.decode(value, { stream: true });
  }
}

async function handler(request: Request): Promise<Response> {
  if (request.method !== "POST") return reply({ error: "Use POST to request a plan." }, 405);
  if (request.headers.get("sec-fetch-site") === "cross-site") return reply({ error: "Open the planner first." }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    return reply({ error: "JSON is required." }, 415);
  const now = Date.now();
  if (!allowRequest(request, now)) return reply({ error: "Too many plans. Try again in a minute." }, 429);
  let body: unknown;
  try { body = await readBoundedJson(request); }
  catch { return reply({ error: "Invalid or oversized plan request." }, 400); }
  const profile = parseProfile(body, now);
  if (!profile) return reply({ error: "Choose a valid activity, place and upcoming time." }, 400);
  const airData = await readForecast(profile.place, now);
  const forecast = airData?.forecast ?? null;
  const plan = makePlan(profile, forecast, now);
  const ai = await readDecision(profile, plan, forecast, now);
  return reply({ plan, decision: ai ?? fallbackDecision(profile, plan.candidates),
    forecast: forecast ? { fetchedAt: forecast.fetchedAt, grid: forecast.grid } : null,
    airQuality: airData?.airQuality ?? null,
    mode: ai ? "gemini" : "rules" });
}


export const POST = handler;
export const GET = handler;
