import { describe, expect, it } from "vitest";
import { evaluate, windowDates, addDays } from "../src/rules";
import type { Config, Itinerary } from "../src/types";
import base from "../config.json";

const cfg = base as Config;
const leg = (from: string, dep: string, to: string, arr: string, fn: string, duration: number) => ({
  departure_airport: { id: from, time: dep },
  arrival_airport: { id: to, time: arr },
  duration,
  airline: "IndiGo",
  flight_number: fn,
});

const nonstop = (price: number): Itinerary => ({
  flights: [leg("BLR", "2027-01-10 13:45", "SXR", "2027-01-10 17:15", "6E 2134", 210)],
  total_duration: 210,
  price,
});

describe("evaluate", () => {
  it("accepts a cheap nonstop and works out the per-seat price", () => {
    // (22950 - 1500 infant) / 3 seats = 7150
    const m = evaluate(nonstop(22950), "2027-01-10", cfg, "https://x");
    expect(m?.kind).toBe("nonstop");
    expect(m?.perSeat).toBe(7150);
    expect(m?.rules).toEqual(["group", "solo"]);
    expect(m?.dep).toBe("13:45");
  });

  it("matches only the solo rule between ₹8,000 and ₹10,000 a seat", () => {
    const m = evaluate(nonstop(3 * 9000 + 1500), "2027-01-10", cfg, "https://x");
    expect(m?.rules).toEqual(["solo"]);
  });

  it("ignores fares above both limits", () => {
    expect(evaluate(nonstop(3 * 12000 + 1500), "2027-01-10", cfg, "https://x")).toBeNull();
  });

  it("accepts a same-plane stop of 1 hour or less", () => {
    const it: Itinerary = {
      flights: [
        leg("BLR", "2027-01-10 06:00", "IXJ", "2027-01-10 09:00", "6E 501", 180),
        leg("IXJ", "2027-01-10 09:45", "SXR", "2027-01-10 10:30", "6E 501", 45),
      ],
      layovers: [{ duration: 45, id: "IXJ" }],
      total_duration: 270,
      price: 20000,
    };
    const m = evaluate(it, "2027-01-10", cfg, "https://x");
    expect(m?.kind).toBe("same-plane");
    expect(m?.stop).toEqual({ airport: "IXJ", minutes: 45 });
  });

  it("rejects a change of plane (different flight numbers)", () => {
    const it: Itinerary = {
      flights: [
        leg("BLR", "2027-01-10 06:00", "DEL", "2027-01-10 08:50", "6E 501", 170),
        leg("DEL", "2027-01-10 09:40", "SXR", "2027-01-10 11:10", "6E 2091", 90),
      ],
      layovers: [{ duration: 50, id: "DEL" }],
      total_duration: 310,
      price: 15000,
    };
    expect(evaluate(it, "2027-01-10", cfg, "https://x")).toBeNull();
  });

  it("rejects a same-plane stop longer than an hour", () => {
    const it: Itinerary = {
      flights: [
        leg("BLR", "2027-01-10 06:00", "IXJ", "2027-01-10 09:00", "6E 501", 180),
        leg("IXJ", "2027-01-10 10:30", "SXR", "2027-01-10 11:15", "6E 501", 45),
      ],
      layovers: [{ duration: 90, id: "IXJ" }],
      total_duration: 315,
      price: 15000,
    };
    expect(evaluate(it, "2027-01-10", cfg, "https://x")).toBeNull();
  });

  it("rejects journeys over the time limit", () => {
    const slow = { ...nonstop(15000), total_duration: 400 };
    expect(evaluate(slow, "2027-01-10", cfg, "https://x")).toBeNull();
  });
});

describe("windowDates", () => {
  it("rolls from tomorrow for daysAhead days", () => {
    const d = windowDates(cfg, "2026-12-13");
    expect(d[0]).toBe("2026-12-14");
    expect(d.at(-1)).toBe(addDays("2026-12-13", cfg.dates.daysAhead));
  });

  it("uses fixed dates and skips the past", () => {
    const fixed = { ...cfg, dates: { mode: "fixed" as const, daysAhead: 0, from: "2026-12-10", to: "2026-12-20" } };
    expect(windowDates(fixed, "2026-12-13")[0]).toBe("2026-12-14");
    expect(windowDates(fixed, "2026-12-13").at(-1)).toBe("2026-12-20");
  });
});
