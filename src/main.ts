import "./style.css";
import { activities, availableTimes, fallbackDecision, formatTime, makePlan, parseProfile,
  places, rationaleText, sourceLinks, eligibleChoices, readAirQuality, usAqiCategory, validateDecision } from "./planner.ts";
import type { Activity, Decision, Forecast, Plan, Profile } from "./planner.ts";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error("Missing interface element: " + id);
  return element as T;
}

const form = byId<HTMLFormElement>("planner");
const locationField = byId<HTMLSelectElement>("place");
const activityField = byId<HTMLSelectElement>("activity");
const timeField = byId<HTMLSelectElement>("time");
const flexField = byId<HTMLSelectElement>("flex");
const status = byId("status");

const print = byId<HTMLButtonElement>("print");
const results = byId("results");
const labelMap: Record<keyof typeof sourceLinks, string> = {
  forecast: "Open-Meteo / CAMS forecast", exposure: "EPA particle pollution",
  indoor: "EPA indoor particle sources", filtration: "EPA guide to air cleaners",
  ventilation: "EPA guidance on outdoor ventilation", travel: "EPA travel alternatives",
};
const travelMap = { car: "Private car", shared: "Shared ride", transit: "Metro or bus", walk: "Walk or cycle", none: "No travel" };

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, css?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (css) element.className = css;
  return element;
}

function link(key: keyof typeof sourceLinks, label = labelMap[key]): HTMLAnchorElement {
  const anchor = make("a", label);
  anchor.href = sourceLinks[key];
  return anchor;
}

for (const [id, place] of Object.entries(places)) locationField.add(new Option(place.label, id));
for (const key of Object.keys(sourceLinks) as Array<keyof typeof sourceLinks>) {
  const item = make("li");
  item.append(link(key));
  byId("source-links").append(item);
}

function updateActivity() {
  const group = new FormData(form).get("persona");
  const list: Activity[] = group === "community" ? ["sports", "gathering", "cleanup"] : ["school", "errands", "recreation"];
  activityField.replaceChildren(...list.map(id => new Option(activities[id], id)));
  updateFlex();
}

function updateFlex() {
  flexField.disabled = activityField.value === "school";
  byId("fixed-note").hidden = !flexField.disabled;
  if (flexField.disabled) flexField.value = "0";
}

function refreshTimes() {
  const old = timeField.value;
  const times = availableTimes(Date.now());
  timeField.replaceChildren(...times.map(at => new Option(formatTime(at), String(at))));
  if (times.includes(Number(old))) timeField.value = old;
}

function clearPlan(title: string, message: string) {
  byId("result-title").textContent = title;
  byId("result-intro").textContent = message;
  byId("comparison").replaceChildren();
  byId("recommendations").replaceChildren();
  byId("empty").hidden = false;
  print.hidden = true;
}

form.addEventListener("change", event => {
  if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) return;
  if (event.target.name === "persona") updateActivity();
  if (event.target.name === "activity") updateFlex();
  if (!print.hidden) {
    clearPlan("Build an updated plan", "Your options changed. Generate a new comparison for your current routine.");
    status.textContent = "Previous plan cleared because your options changed.";
  }
});
print.addEventListener("click", () => window.print());
updateActivity();
refreshTimes();

type Result = {
  plan: Plan;
  decision: Decision;
  mode: "gemini" | "rules";
  forecast: Pick<Forecast, "fetchedAt" | "grid"> | null;
  airQuality?: unknown;
};

const airTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

function airOverview(place: Profile["place"], input: unknown) {
  const current = readAirQuality(input);
  const card = make("section", undefined, "air-overview");
  card.setAttribute("aria-labelledby", "air-overview-title");
  const title = make("h3", places[place].label + " air quality");
  title.id = "air-overview-title";
  const metrics = make("dl", undefined, "air-metrics");
  const aqi = current?.aqi ?? null;
  const pm25 = current?.pm25 ?? null;
  for (const [label, value, detail] of [
    ["Modelled US AQI", aqi === null ? "Unavailable" : String(aqi), aqi === null ? "" : usAqiCategory(aqi)],
    ["Current modelled PM₂.₅", pm25 === null ? "Unavailable" : pm25.toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " µg/m³", ""],
  ]) {
    const metric = make("div");
    metric.append(make("dt", label), make("dd", value));
    if (detail) metric.append(make("dd", detail, "air-category"));
    metrics.append(metric);
  }
  const timing = current
    ? "Model valid " + airTime.format(current.validAt) + " IST · Retrieved " + airTime.format(current.fetchedAt) + " IST."
    : "Current model data unavailable. The routine comparison is shown separately.";
  const context = make("p", "These are regional model estimates, not monitoring-station readings or Indian CPCB AQI.", "air-note");
  const attribution = make("p", undefined, "air-note");
  attribution.append(link("forecast", "Open-Meteo / CAMS"), " · ");
  const stations = make("a", "Official CPCB station AQI ↗");
  stations.href = "https://airquality.cpcb.gov.in/AQI_India/";
  attribution.append(stations);
  card.append(title, metrics, make("p", timing, "air-note"), context, attribution);
  return card;
}

function isResult(value: unknown, profile: Profile): value is Result {
  if (!value || typeof value !== "object") return false;
  const { plan, decision, mode, forecast } = value as Partial<Result>;
  const point = (item: Plan["baseline"] | undefined) => item === null ||
    (item !== undefined && Number.isFinite(item.at) && Number.isFinite(item.pm) && item.pm >= 0);
  return (mode === "gemini" || mode === "rules") && Boolean(plan &&
    point(plan.baseline) && point(plan.alternative) &&
    Array.isArray(plan.candidates) && plan.candidates.every(item =>
      item && [item.id, item.category, item.title, item.impact, item.condition].every(text => typeof text === "string") &&
      ["Outdoor exposure", "Indoor particles", "Vehicle emissions"].includes(item.category) &&
      Object.hasOwn(sourceLinks, item.source)) && validateDecision(decision, eligibleChoices(profile, plan.candidates)) &&
    (forecast === null || (forecast && Number.isFinite(forecast.fetchedAt) &&
      Array.isArray(forecast.grid) && forecast.grid.length === 2 && forecast.grid.every(Number.isFinite))));
}

function show(profile: Profile, { plan, decision, mode, forecast, airQuality }: Result) {
  const selected = decision.actions.flatMap(id => plan.candidates.filter(action => action.id === id));
  const chosen = selected.find(action => action.category === "Outdoor exposure");
  const transport = selected.find(action => action.category === "Vehicle emissions");
  const time = chosen?.id === "reschedule" && plan.alternative ? plan.alternative.at : profile.time;
  const pm = chosen?.id === "reschedule" ? plan.alternative : plan.baseline;
  byId("empty").hidden = true;
  byId("result-title").textContent = activities[profile.activity];
  byId("result-intro").textContent = places[profile.place].label + " · " +
    (profile.persona === "household" ? "Household plan" : "Community plan");
  const comparisons = make("div", undefined, "comparison-grid");
  const before = make("section", undefined, "comparison-card");
  const after = make("section", undefined, "comparison-card change");
  const estimate = (point: Plan["baseline"]) => point
    ? "Model PM₂.₅: " + Math.round(point.pm) + " µg/m³ outdoors"
    : "Outdoor forecast unavailable for this time";
  before.append(make("h3", "Your original plan"), make("strong", formatTime(profile.time) + " IST"),
    make("p", travelMap[profile.travel]), make("small", estimate(plan.baseline)));
  after.append(make("h3", "Recommended plan"), make("strong", formatTime(time) + " IST"),
    make("p", chosen?.id === "move-inside" ? "Use the indoor backup" : time === profile.time ? "Keep the planned time" : "Consider this alternative time"),
    make("p", transport?.title ?? travelMap[profile.travel]),
    make("small", estimate(pm)));
  if (chosen?.id === "reschedule" && plan.baseline && pm) {
    const difference = Math.round(plan.baseline.pm) - Math.round(pm.pm);
    after.append(make("p", difference + " µg/m³ lower in the outdoor model at that time.", "comparison-detail"));
  } else if (chosen?.id === "move-inside") {
    after.append(make("p", "The indoor backup changes where you spend time. The value above describes outdoor air.", "comparison-detail"));
  }
  comparisons.append(before, after);
  const source = make("p", undefined, "data-note");
  if (forecast) {
    const displayGrid = forecast.grid.map(value => value.toFixed(2)).join(", ");
    source.append("Regional model forecast · grid ", displayGrid, " · retrieved ", formatTime(forecast.fetchedAt),
      " IST · interpolated to local hours. ", link("forecast"));
  } else {
    source.textContent = "The regional forecast is unavailable. This plan uses your inputs and general guidance, with no forecast-based time suggestion.";
  }
  const alternatives = make("div", undefined, "opportunity");
  if (chosen?.id !== "reschedule" && plan.alternative) {
    const { at, pm } = plan.alternative;
    alternatives.append(make("strong", "Another option within your time window"),
      make("p", formatTime(at) + " IST · modeled outdoor PM₂.₅ " + Math.round(pm) + " µg/m³. Check availability before moving your plan."));
  } else if (profile.flex > 0 && plan.baseline && !plan.alternative) {
    alternatives.append(make("p", "No noticeably lower modeled hour was found in the available time window."));
  }
  byId("comparison").replaceChildren(airOverview(profile.place, airQuality), comparisons, source, alternatives);

  const modeText = mode === "gemini" ? "Gemini-assisted plan" : "Rules-based plan · AI unavailable";
  const notes = make("div", undefined, "plan-note");
  notes.append(make("strong", modeText), make("p", rationaleText[decision.rationale]));
  const section = byId("recommendations");
  section.replaceChildren(notes);
  for (const action of selected) {
    const article = make("article", undefined, "action");
    article.append(make("p", action.category, "action-type"), make("h3", action.title),
      make("p", action.impact), make("p", action.condition, "muted"), link(action.source, labelMap[action.source] + " ↗"));
    section.append(article);
  }
  const indoorNote = make("aside", undefined, "organizer");
  indoorNote.append(make("h3", "Ventilation check"), make("p",
    profile.persona === "community"
      ? "Ask the venue manager how they ventilate and filter the occupied room. Check local outdoor conditions before opening windows."
      : "Check local outdoor conditions before opening windows. When outdoor air is polluted, prioritise removing indoor sources and use suitable filtration if available."),
    link("ventilation"));
  section.append(indoorNote);
  if (profile.persona === "community") {
    const tip = make("aside", undefined, "organizer");
    const indoorBackup = profile.indoor && plan.candidates.some(action => action.id === "move-inside");
    tip.append(make("h3", "Participant handoff"),
      make("p", (time === profile.time ? "Keep " : "Confirm the proposed ") + formatTime(time) + " IST. " +
        (indoorBackup ? "Confirm the indoor space as a backup and tell participants where to meet." :
          "Tell participants which outdoor activities they can shorten or skip, and when you will confirm the plan.")),
      make("p", "Check the travel option at the final time and share any changes before people leave."));
    section.append(tip);
  }
  print.hidden = false;
  requestAnimationFrame(() => results.focus());
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const now = Date.now();
  const data = new FormData(form);
  const profile = parseProfile({
    persona: data.get("persona"), place: data.get("place"), activity: data.get("activity"),
    time: Number(data.get("time")), flex: Number(data.get("flex") ?? 0), travel: data.get("travel"),
    transit: data.has("transit"), shared: data.has("shared"), indoor: data.has("indoor"), exhaust: data.has("exhaust"),
    filtration: data.has("filtration"),
    priority: data.get("priority"),
  }, now);
  if (!profile) {
    clearPlan("Confirm your planned time", "Choose an upcoming time to build an updated comparison.");
    refreshTimes();
    status.textContent = "Please confirm a new upcoming time and try again.";
    timeField.focus();
    return;
  }
  const fields = Array.from(form.elements).filter((element): element is HTMLInputElement | HTMLSelectElement | HTMLButtonElement =>
    element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLButtonElement);
  const enabled = fields.filter(element => !element.disabled);
  for (const element of enabled) element.disabled = true;
  clearPlan("Comparing your options…", "Checking the regional forecast and the options you selected.");
  results.setAttribute("aria-busy", "true");
  status.textContent = "Checking the forecast and comparing your options…";
  try {
    const response = await fetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile), signal: AbortSignal.timeout(12500) });
    if (!response.ok) {
      if (response.status === 429 || response.headers.get("x-vercel-mitigated") === "deny") throw new Error("limit");
      throw new Error("service");
    }
    const result: unknown = await response.json();
    if (!isResult(result, profile)) throw new Error("service");
    show(profile, result);
    status.textContent = result.mode === "gemini" ? "Your Gemini-assisted plan is ready." : "Your rules-based plan is ready.";
  } catch (error) {
    const plan = makePlan(profile, null, now);
    show(profile, { plan, decision: fallbackDecision(profile, plan.candidates), forecast: null, mode: "rules" });
    status.textContent = error instanceof Error && error.message === "limit"
      ? "Request limit reached. A local plan is ready. Try again in a minute."
      : "The online service could not be reached. A local plan is ready.";
  } finally {
    results.removeAttribute("aria-busy");
    for (const element of enabled) element.disabled = false;
    updateFlex();
  }
});
