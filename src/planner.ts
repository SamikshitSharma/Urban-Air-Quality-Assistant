export const places = {
  delhi: { label: "Central Delhi", latitude: 28.6139, longitude: 77.2090 },
  noida: { label: "Noida", latitude: 28.5355, longitude: 77.3910 },
  gurugram: { label: "Gurugram", latitude: 28.4595, longitude: 77.0266 },
  ghaziabad: { label: "Ghaziabad", latitude: 28.6692, longitude: 77.4538 },
  faridabad: { label: "Faridabad", latitude: 28.4089, longitude: 77.3178 },
} as const;

export const activities = {
  school: "School pickup or drop-off", errands: "Errands", recreation: "Outdoor exercise",
  sports: "Community sports session", gathering: "Residents’ gathering", cleanup: "Community cleanup",
} as const;

export type Place = keyof typeof places;
export type Activity = keyof typeof activities;
export type Profile = {
  persona: "household" | "community";
  place: Place;
  activity: Activity;
  time: number;
  flex: number;
  travel: "car" | "shared" | "transit" | "walk" | "none";
  transit: boolean;
  shared: boolean;
  indoor: boolean;
  exhaust: boolean;
  filtration: boolean;
  priority: "exposure" | "emissions" | "practicality";
};

export type Point = { at: number; pm: number };
export type Forecast = { points: Point[]; fetchedAt: number; grid: [number, number] };
export type AirQuality = { aqi: number | null; pm25: number | null; validAt: number; fetchedAt: number };

export function usAqiCategory(value: number): string {
  if (value <= 50) return "Good";
  if (value <= 100) return "Moderate";
  if (value <= 150) return "Unhealthy for sensitive groups";
  if (value <= 200) return "Unhealthy";
  if (value <= 300) return "Very unhealthy";
  return "Hazardous";
}

export function readAirQuality(input: unknown): AirQuality | null {
  if (!input || typeof input !== "object") return null;
  const { aqi, pm25, validAt, fetchedAt } = input as Partial<AirQuality>;
  const hour = 3600000;
  if (typeof validAt !== "number" || typeof fetchedAt !== "number" ||
      !Number.isSafeInteger(validAt) || !Number.isSafeInteger(fetchedAt) ||
      validAt < 0 || fetchedAt > 8.64e15 || validAt > 8.64e15 || Math.abs(fetchedAt - validAt) > 2 * hour) return null;
  const index = typeof aqi === "number" && Number.isSafeInteger(aqi) && aqi >= 0 ? aqi : null;
  const particles = typeof pm25 === "number" && Number.isFinite(pm25) && pm25 >= 0 ? pm25 : null;
  return index === null && particles === null ? null : { aqi: index, pm25: particles, validAt, fetchedAt };
}

export type Candidate = {
  id: string;
  category: "Outdoor exposure" | "Indoor particles" | "Vehicle emissions";
  title: string;
  impact: string;
  condition: string;
  source: keyof typeof sourceLinks;
};

export const sourceLinks = {
  forecast: "https://open-meteo.com/en/docs/air-quality-api",
  exposure: "https://www.epa.gov/pmcourse/frequent-questions-about-particle-pollution",
  indoor: "https://www.epa.gov/indoor-air-quality-iaq/sources-indoor-particulate-matter-pm",
  filtration: "https://www.epa.gov/indoor-air-quality-iaq/guide-air-cleaners-home",
  ventilation: "https://www.epa.gov/indoor-air-quality-iaq/biological-contaminants-and-indoor-air-quality",
  travel: "https://www.epa.gov/transportation-air-pollution-and-climate-change/what-you-can-do-reduce-pollution-vehicles-and",
};

export function parseProfile(input: unknown, now: number): Profile | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { persona, place, activity, time, flex, travel, transit, shared, indoor, exhaust, filtration = false, priority } =
    input as Record<string, unknown>;
  if (persona !== "household" && persona !== "community") return null;
  const options = persona === "household" ? ["school", "errands", "recreation"] : ["sports", "gathering", "cleanup"];
  if (typeof place !== "string" || !Object.hasOwn(places, place) ||
      typeof activity !== "string" || !options.includes(activity) ||
      typeof time !== "number" || !Number.isSafeInteger(time) || time < now ||
      time > now + 30 * 3600000 || (time + 19800000) % 3600000 !== 0 ||
      typeof flex !== "number" || ![0, 3, 6].includes(flex) || (activity === "school" && flex !== 0) ||
      (travel !== "car" && travel !== "shared" && travel !== "transit" && travel !== "walk" && travel !== "none") ||
      typeof transit !== "boolean" || typeof shared !== "boolean" ||
      typeof indoor !== "boolean" || typeof exhaust !== "boolean" || typeof filtration !== "boolean" ||
      (priority !== "exposure" && priority !== "emissions" && priority !== "practicality")) return null;
  return { persona, place: place as Place, activity: activity as Activity, time, flex,
    travel, transit, shared, indoor, exhaust, filtration, priority };
}

export function formatTime(at: number): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short",
    hour: "numeric", minute: "2-digit", hour12: true }).format(at);
}

export function availableTimes(now: number): number[] {
  const next = Math.ceil((now + 19800000 + 60000) / 3600000) * 3600000 - 19800000;
  return Array.from({ length: 18 }, (_, offset) => next + offset * 3600000);
}

export function makePlan(profile: Profile, forecast: Forecast | null, now: number) {
  const category = { outdoor: "Outdoor exposure", indoor: "Indoor particles", travel: "Vehicle emissions" } as const;
  const baseline = forecast?.points.find(({ at }) => at === profile.time);
  const alternative = profile.flex > 0 && baseline
    ? forecast?.points.filter(({ at, pm }) => at !== baseline.at && at >= now &&
        Math.abs(at - baseline.at) <= profile.flex * 3600000 && baseline.pm - pm >= 5)
      .sort((a, b) => a.pm - b.pm || Math.abs(a.at - baseline.at) - Math.abs(b.at - baseline.at) || a.at - b.at)[0]
    : undefined;
  const moveInside = profile.indoor && ["recreation", "sports", "gathering"].includes(profile.activity);
  const candidates: Candidate[] = [];

  if (alternative) candidates.push({
    id: "reschedule", category: category.outdoor, title: "Consider " + formatTime(alternative.at) + " IST",
    impact: "The regional model estimates lower outdoor PM₂.₅ at this time. Individual exposure also depends on where you go, how long you stay, and what you do.",
    condition: "Use this option only if the revised time works for everyone involved.", source: "forecast",
  });
  if (moveInside) candidates.push({
    id: "move-inside", category: category.outdoor, title: "Use the indoor backup at the planned time",
    impact: "This cuts time spent outdoors. Indoor air quality depends on the venue, its air handling, and indoor sources.",
    condition: "Confirm that the indoor space is suitable and available.", source: "exposure",
  });
  candidates.push({
    id: "shorten", category: category.outdoor,
    title: profile.activity === "school" ? "Keep pickup fixed and shorten outdoor waiting" : "Keep the time and shorten outdoor activity",
    impact: "Shorter outdoor time can reduce time exposed to outdoor particles. Strenuous activity can increase the amount inhaled.",
    condition: profile.persona === "community" ? "Tell participants which outdoor segments are optional." : "Adjust only parts of the routine you control.",
    source: "exposure",
  });
  if (profile.filtration) candidates.push({
    id: "filter", category: category.indoor,
    title: profile.persona === "community" ? "Use filtration in the occupied room" : "Run the air cleaner where you spend time",
    impact: "A properly sized portable particle air cleaner can lower airborne particles in the room where it operates.",
    condition: "Use a unit sized for the room and avoid ozone-generating devices. Keep indoor smoke and incense out of the space.",
    source: "filtration",
  });
  if (profile.exhaust) candidates.push({
    id: "exhaust", category: category.indoor, title: "Use the externally vented cooking exhaust",
    impact: "An exhaust fan vented outdoors can remove particles released while cooking.",
    condition: "Use the externally vented fan when cooking at home or at the venue.", source: "indoor",
  });
  candidates.push({
    id: "indoor-sources", category: category.indoor, title: profile.persona === "community"
      ? "Use smoke-free indoor arrangements" : "Reduce smoke and particles generated indoors",
    impact: "Avoiding indoor smoking, incense and burnt food reduces common sources of indoor particles.",
    condition: "Use the steps that apply to your space and normal routine.", source: "indoor",
  });
  if (profile.travel === "car" && profile.transit) candidates.push({
    id: "transit", category: category.travel, title: "Use an available Metro or bus service",
    impact: "Replacing the planned private-car trip avoids that car’s exhaust during the trip if it has a combustion engine. This does not estimate total transit emissions.",
    condition: "Check access, service times and outdoor waiting before changing plans.", source: "travel",
  });
  if (profile.travel === "car" && profile.shared) candidates.push({
    id: "shared", category: category.travel, title: "Share a lift that replaces separate car trips",
    impact: "Combining existing trips can reduce the number of vehicles making the journey.",
    condition: "Count a trip as avoided only when the separate car journey is actually replaced.", source: "travel",
  });
  if (profile.travel === "car") candidates.push({
    id: "combine", category: category.travel,
    title: profile.activity === "cleanup" || profile.activity === "gathering"
      ? "Combine compatible supply trips" : "Combine compatible stops into one trip",
    impact: "Avoiding an extra trip can reduce vehicle activity and tailpipe emissions from combustion vehicles.",
    condition: "Compare the routes first. Keep the original plan if combining stops adds driving or fails your constraints.", source: "travel",
  });
  candidates.push({
    id: "keep-travel", category: category.travel, title: "Keep the existing travel mode if it works",
    impact: profile.travel === "car"
      ? "Keeping the same car trip leaves its emissions unchanged. Skip any extra trip that the routine does not require."
      : profile.travel === "none" ? "Avoiding a new dedicated car journey avoids emissions from that journey."
      : "Keeping the planned mode can avoid adding a separate car trip. Outdoor waiting or exertion still matters for exposure.",
    condition: "Recheck the plan if the available mode or activity changes.", source: "travel",
  });
  return { baseline: baseline ?? null, alternative: alternative ?? null, candidates };
}

export type Plan = ReturnType<typeof makePlan>;
export type Decision = { actions: string[]; lead: string; rationale: "compare-time" | "preserve-time" | "available-transport" | "control-sources" };

export function validateDecision(input: unknown, candidates: Candidate[]): Decision | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { actions, lead, rationale } = input as Record<string, unknown>;
  if (Object.keys(input).length !== 3 || !Array.isArray(actions) || actions.length !== 3 ||
      typeof lead !== "string" || actions[0] !== lead) return null;
  const selected = actions.map(id => candidates.find(candidate => candidate.id === id));
  if (selected.some(item => !item) || new Set(selected.map(item => item?.category)).size !== 3) return null;
  if (rationale !== rationaleFor(lead)) return null;
  return { actions: [...actions], lead, rationale: rationaleFor(lead) };
}

export function rationaleFor(lead: string): Decision["rationale"] {
  if (lead === "reschedule") return "compare-time";
  if (["exhaust", "indoor-sources", "filter"].includes(lead)) return "control-sources";
  if (["transit", "shared", "combine", "keep-travel"].includes(lead)) return "available-transport";
  return "preserve-time";
}

export function eligibleChoices(profile: Profile, candidates: Candidate[]): Candidate[] {
  if (profile.priority !== "practicality") return candidates;
  return candidates.filter(item => item.category === "Indoor particles" || ["shorten", "keep-travel"].includes(item.id));
}

export function fallbackDecision(profile: Profile, candidates: Candidate[]): Decision {
  const eligible = eligibleChoices(profile, candidates);
  function pick(category: Candidate["category"]): string {
    const item = eligible.find(candidate => candidate.category === category);
    if (!item) throw new Error("Planning invariant: missing " + category);
    return item.id;
  }
  const outside = pick("Outdoor exposure");
  const inside = pick("Indoor particles");
  const travel = profile.priority === "emissions" ? pick("Vehicle emissions") : "keep-travel";
  const actions = profile.priority === "emissions" ? [travel, outside, inside] : [outside, inside, travel];
  return { actions, lead: actions[0], rationale: rationaleFor(actions[0]) };
}

export const rationaleText: Record<Decision["rationale"], string> = {
  "compare-time": "Start with the timing trade-off. Your schedule allows a move and the model estimates lower outdoor particle concentration at the alternative time.",
  "preserve-time": "Start with changes that keep the original time. Adjust how and where the activity happens.",
  "available-transport": "Start with the travel decision. Compare the available option with the original journey and check that it meets your constraints.",
  "control-sources": "Start with indoor sources. This action uses the resources you said are available.",
};
