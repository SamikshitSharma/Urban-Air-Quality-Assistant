import "./style.css";
import { activities, availableTimes, fallbackDecision, formatTime, makePlan, parseProfile,
  places, rationaleText, sourceLinks } from "./planner.ts";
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
const labelMap = { forecast: "Open-Meteo / CAMS forecast", exposure: "EPA particle pollution", indoor: "EPA indoor particle sources", travel: "EPA travel alternatives" };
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

form.addEventListener("change", event => {
  if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) return;
  if (event.target.name === "persona") updateActivity();
  if (event.target.name === "activity") updateFlex();
  if (!print.hidden) status.textContent = "Options changed. Build a new plan to apply them.";
});
print.addEventListener("click", () => window.print());
updateActivity();
refreshTimes();

type Result = { plan: Plan; decision: Decision; mode: "gemini" | "rules"; forecast: Pick<Forecast, "fetchedAt" | "grid"> | null };

function show(profile: Profile, { plan, decision, mode, forecast }: Result) {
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
  before.append(make("h3", "Original"), make("strong", formatTime(profile.time) + " IST"),
    make("p", travelMap[profile.travel]), make("small", estimate(plan.baseline)));
  after.append(make("h3", "Suggested"), make("strong", formatTime(time) + " IST"),
    make("p", chosen?.id === "move-inside" ? "Use the indoor backup" : time === profile.time ? "Keep the planned time" : "Consider this alternative time"),
    make("p", transport?.title ?? travelMap[profile.travel]),
    make("small", estimate(pm)));
  comparisons.append(before, after);
  const source = make("p", undefined, "data-note");
  if (forecast) {
    const displayGrid = forecast.grid.map(value => value.toFixed(2)).join(", ");
    source.append("Regional model forecast · grid ", displayGrid, " · retrieved ", formatTime(forecast.fetchedAt),
      " IST · interpolated to local hours. ", link("forecast", "Source"));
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
  byId("comparison").replaceChildren(comparisons, source, alternatives);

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
    priority: data.get("priority"),
  }, now);
  if (!profile) {
    refreshTimes();
    status.textContent = "Please confirm a new upcoming time and try again.";
    timeField.focus();
    return;
  }
  const fields = Array.from(form.elements).filter((element): element is HTMLInputElement | HTMLSelectElement | HTMLButtonElement =>
    element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLButtonElement);
  const enabled = fields.filter(element => !element.disabled);
  for (const element of enabled) element.disabled = true;
  results.setAttribute("aria-busy", "true");
  status.textContent = "Checking the forecast and comparing your options…";
  try {
    const response = await fetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile), signal: AbortSignal.timeout(12000) });
    if (!response.ok) {
      if (response.status === 429 || response.headers.get("x-vercel-mitigated") === "deny") throw new Error("limit");
      throw new Error("service");
    }
    const result = await response.json() as Result;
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
