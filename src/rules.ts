import type { Config, Itinerary, Match } from "./types";

const hhmm = (t: string) => t.slice(11, 16);

/**
 * Decides whether one itinerary is a flight Islam wants and, if so, which price rules it meets.
 * Pure function: no network, easy to test.
 */
export function evaluate(it: Itinerary, date: string, cfg: Config, link: string): Match | null {
  const legs = it.flights ?? [];
  if (!legs.length || typeof it.price !== "number") return null;

  // Nonstop, or one stop on the same plane: every leg carries the same flight number.
  let kind: Match["kind"];
  let stop: Match["stop"];
  if (legs.length === 1) {
    kind = "nonstop";
  } else if (legs.length === 2 && cfg.flights.allowSamePlaneStop) {
    const sameNumber = norm(legs[0].flight_number) === norm(legs[1].flight_number);
    const lay = it.layovers?.[0];
    const minutes = lay?.duration ?? minutesBetween(legs[0].arrival_airport.time, legs[1].departure_airport.time);
    if (!sameNumber || lay?.overnight || minutes > cfg.flights.samePlaneStopMaxMinutes) return null;
    kind = "same-plane";
    stop = { airport: lay?.id ?? legs[0].arrival_airport.id, minutes };
  } else {
    return null;
  }

  if (it.total_duration > cfg.flights.maxJourneyMinutes) return null;

  const seats = cfg.party.adults + cfg.party.children;
  const perSeat = Math.round((it.price - cfg.infantFeeEstimate * cfg.party.infantsOnLap) / seats);
  const rules: Match["rules"] = [];
  if (perSeat < cfg.rules.groupMaxPerSeat) rules.push("group");
  if (perSeat < cfg.rules.soloMaxPerSeat) rules.push("solo");
  if (!rules.length) return null;

  return {
    date,
    airline: legs[0].airline,
    flightNumbers: [...new Set(legs.map((l) => l.flight_number))],
    kind,
    stop,
    dep: hhmm(legs[0].departure_airport.time),
    arr: hhmm(legs[legs.length - 1].arrival_airport.time),
    durationMin: it.total_duration,
    familyTotal: it.price,
    perSeat,
    rules,
    link,
  };
}

const norm = (s: string) => s.replace(/\s+/g, "").toUpperCase();

function minutesBetween(a: string, b: string) {
  return Math.round((Date.parse(b.replace(" ", "T")) - Date.parse(a.replace(" ", "T"))) / 60000);
}

/** All departure dates (YYYY-MM-DD, IST) the watch covers today. */
export function windowDates(cfg: Config, today: string): string[] {
  const start = cfg.dates.mode === "fixed" && cfg.dates.from > today ? cfg.dates.from : addDays(today, 1);
  const end = cfg.dates.mode === "fixed" ? cfg.dates.to : addDays(today, cfg.dates.daysAhead);
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today's date in India. */
export function todayIST(now = new Date()) {
  return new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10);
}
