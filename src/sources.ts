import type { Config, Env, Itinerary } from "./types";

/**
 * Travelpayouts (Aviasales) Data API: cached cheapest direct fares per date.
 * Free, but prices are 2–7 days old, so it only ranks dates; SerpApi confirms them.
 * Returns date -> cheapest cached price (one adult).
 */
export async function scanDirectFares(env: Env, cfg: Config, months: string[]): Promise<Map<string, number>> {
  const best = new Map<string, number>();
  for (const month of months) {
    const u = new URL("https://api.travelpayouts.com/aviasales/v3/prices_for_dates");
    u.search = new URLSearchParams({
      origin: cfg.route.from,
      destination: cfg.route.to,
      departure_at: month,
      one_way: "true",
      direct: "true",
      currency: cfg.currency.toLowerCase(),
      market: "in",
      sorting: "price",
      limit: "1000",
    }).toString();
    const res = await fetch(u, { headers: { "X-Access-Token": env.TRAVELPAYOUTS_TOKEN ?? "" } });
    if (!res.ok) throw new SourceError("travelpayouts", `HTTP ${res.status}`);
    const body = (await res.json()) as { success?: boolean; data?: { departure_at: string; price: number }[]; error?: string };
    if (body.success === false) throw new SourceError("travelpayouts", body.error ?? "request failed");
    for (const row of body.data ?? []) {
      const d = row.departure_at.slice(0, 10);
      if (!best.has(d) || row.price < best.get(d)!) best.set(d, row.price);
    }
  }
  return best;
}

/** SerpApi Google Flights: a live search for the whole family on one date. */
export async function searchFamily(env: Env, cfg: Config, date: string) {
  const u = new URL("https://serpapi.com/search.json");
  u.search = new URLSearchParams({
    engine: "google_flights",
    departure_id: cfg.route.from,
    arrival_id: cfg.route.to,
    outbound_date: date,
    type: "2", // one way
    adults: String(cfg.party.adults),
    children: String(cfg.party.children),
    infants_on_lap: String(cfg.party.infantsOnLap),
    stops: cfg.flights.allowSamePlaneStop ? "2" : "1", // 1 = nonstop only, 2 = up to 1 stop
    currency: cfg.currency,
    gl: "in",
    hl: "en",
    api_key: env.SERPAPI_KEY,
  }).toString();
  const res = await fetch(u);
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    best_flights?: Itinerary[];
    other_flights?: Itinerary[];
    search_metadata?: { google_flights_url?: string };
  };
  // "Google hasn't returned any results" just means no flights that day.
  if (body.error && !/hasn't returned any results/i.test(body.error)) throw new SourceError("serpapi", body.error);
  if (!res.ok && !body.error) throw new SourceError("serpapi", `HTTP ${res.status}`);
  return {
    itineraries: [...(body.best_flights ?? []), ...(body.other_flights ?? [])],
    link: body.search_metadata?.google_flights_url ?? "https://www.google.com/travel/flights",
  };
}

export class SourceError extends Error {
  constructor(public source: "travelpayouts" | "serpapi" | "telegram", message: string) {
    super(`${source}: ${message}`);
  }
}
