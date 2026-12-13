export interface Env {
  FW: KVNamespace;
  SERPAPI_KEY: string;
  TRAVELPAYOUTS_TOKEN?: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
  /** Optional: lets you trigger a run by hand at /run?key=… */
  RUN_KEY?: string;
}

export interface Config {
  route: { from: string; to: string };
  dates: { mode: "rolling" | "fixed"; daysAhead: number; from: string; to: string };
  party: { adults: number; children: number; infantsOnLap: number };
  infantFeeEstimate: number;
  rules: { soloMaxPerSeat: number; groupMaxPerSeat: number };
  flights: { allowSamePlaneStop: boolean; samePlaneStopMaxMinutes: number; maxJourneyMinutes: number };
  budget: { serpapiPerRun: number; serpapiPerMonth: number };
  realertOnPriceDrop: boolean;
  currency: string;
}

/** One leg as SerpApi returns it. */
export interface Leg {
  departure_airport: { id: string; name?: string; time: string };
  arrival_airport: { id: string; name?: string; time: string };
  duration: number;
  airline: string;
  flight_number: string;
  airplane?: string;
  overnight?: boolean;
}

/** One itinerary as SerpApi returns it (best_flights / other_flights). */
export interface Itinerary {
  flights: Leg[];
  layovers?: { duration: number; id: string; name?: string; overnight?: boolean }[];
  total_duration: number;
  price?: number;
  booking_token?: string;
}

export interface Match {
  date: string; // YYYY-MM-DD
  airline: string;
  flightNumbers: string[];
  kind: "nonstop" | "same-plane";
  stop?: { airport: string; minutes: number };
  dep: string; // HH:MM
  arr: string; // HH:MM
  durationMin: number;
  familyTotal: number;
  perSeat: number;
  rules: ("solo" | "group")[];
  link: string;
}
