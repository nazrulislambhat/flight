import rawConfig from "../config.json";
import type { Config, Env, Match } from "./types";
import { evaluate, todayIST, windowDates } from "./rules";
import { scanDirectFares, searchFamily, SourceError } from "./sources";
import { alertText, problemText, send } from "./telegram";

const cfg = rawConfig as Config;

export default {
  // Daily run (schedule in wrangler.toml).
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(run(env));
  },

  // GET /status → last run summary (no secrets).
  // GET /run?key=…  → run now.   GET /test?key=… → send a Telegram test message.
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/status") {
      const last = (await env.FW.get("last", "json")) ?? { message: "No run yet" };
      // Only says whether each secret exists, never its value.
      const secrets = {
        SERPAPI_KEY: !!env.SERPAPI_KEY,
        TELEGRAM_BOT_TOKEN: !!env.TELEGRAM_BOT_TOKEN,
        RUN_KEY: !!env.RUN_KEY,
        TRAVELPAYOUTS_TOKEN: !!env.TRAVELPAYOUTS_TOKEN,
      };
      return Response.json({ secrets, last });
    }
    const authorised = !!env.RUN_KEY && (url.searchParams.get("key") ?? "").trim() === env.RUN_KEY.trim();
    if (url.pathname === "/run" && authorised) return Response.json(await run(env));
    if (url.pathname === "/test" && authorised) {
      await send(env, "✅ <b>Flight Watch is connected.</b>\nYou'll only hear from me when a flight matches your rules.");
      return Response.json({ ok: true });
    }
    if (url.pathname === "/run" || url.pathname === "/test") {
      return new Response(env.RUN_KEY ? "Wrong key: it doesn't match the RUN_KEY secret." : "RUN_KEY secret isn't set.", { status: 403 });
    }
    return new Response("Flight Watch", { status: 200 });
  },
};

export async function run(env: Env) {
  const today = todayIST();
  const month = today.slice(0, 7);
  const dates = windowDates(cfg, today);
  const summary = {
    ranAt: new Date().toISOString(),
    window: dates.length ? `${dates[0]} → ${dates[dates.length - 1]}` : "empty",
    scanned: 0,
    checked: [] as string[],
    matches: 0,
    alerted: 0,
    cheapestPerSeat: null as null | { date: string; perSeat: number },
    // Per date: flights Google returned, how many fit the stop/time rules, cheapest per seat of any flight.
    seen: {} as Record<string, { flights: number; eligible: number; cheapestAnyPerSeat: number | null; nonstops: number }>,
    travelpayoutsRows: 0,
    serpapiUsedThisMonth: 0,
    problems: [] as string[],
  };
  if (!dates.length) return save(env, summary);

  // How many live searches can this run spend?
  const usageKey = `usage:${month}`;
  let used = Number((await env.FW.get(usageKey)) ?? 0);
  const allowance = Math.max(0, Math.min(cfg.budget.serpapiPerRun, cfg.budget.serpapiPerMonth - used));
  if (allowance === 0) {
    await problem(env, today, "serpapi-budget", "Monthly search limit reached", `Used ${used}/${cfg.budget.serpapiPerMonth} this month. Checks resume next month.`);
    summary.problems.push("monthly budget used up");
    summary.serpapiUsedThisMonth = used;
    return save(env, summary);
  }

  // 1. Rank dates with the free cached scan.
  // Travelpayouts is optional: without a token, the live checks just rotate through every date.
  let cached = new Map<string, number>();
  if (env.TRAVELPAYOUTS_TOKEN) try {
    const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
    cached = await scanDirectFares(env, cfg, months);
    summary.travelpayoutsRows = cached.size;
  } catch (e) {
    await problem(env, today, "travelpayouts", "Travelpayouts scan failed", String(e));
    summary.problems.push(String(e));
  }
  const inWindow = dates.filter((d) => cached.has(d)).sort((a, b) => cached.get(a)! - cached.get(b)!);
  summary.scanned = inWindow.length;

  // 2. Pick dates: the cheapest cached ones, then rotate through the rest so every date gets checked.
  const picks: string[] = inWindow.slice(0, Math.max(0, allowance - 2));
  let pointer = Number((await env.FW.get("rotation")) ?? 0);
  for (let i = 0; picks.length < allowance && i < dates.length; i++) {
    const d = dates[(pointer + i) % dates.length];
    if (!picks.includes(d)) picks.push(d);
    if (picks.length === allowance) pointer = (pointer + i + 1) % dates.length;
  }
  await env.FW.put("rotation", String(pointer));

  // 3. Live searches.
  const matches: Match[] = [];
  for (const date of picks) {
    try {
      const { itineraries, link } = await searchFamily(env, cfg, date);
      used++;
      await env.FW.put(usageKey, String(used), { expirationTtl: 60 * 60 * 24 * 40 });
      summary.checked.push(date);
      const seats = cfg.party.adults + cfg.party.children;
      const row = { flights: itineraries.length, eligible: 0, cheapestAnyPerSeat: null as number | null, nonstops: 0 };
      for (const it of itineraries) {
        if ((it.flights?.length ?? 0) === 1) row.nonstops++;
        if (typeof it.price === "number") {
          const any = Math.round((it.price - cfg.infantFeeEstimate * cfg.party.infantsOnLap) / seats);
          if (row.cheapestAnyPerSeat === null || any < row.cheapestAnyPerSeat) row.cheapestAnyPerSeat = any;
        }
        const m = evaluate(it, date, cfg, link);
        if (m) matches.push(m);
        // Track the cheapest eligible seat price for /status, match or not.
        const probe = evaluate(it, date, { ...cfg, rules: { soloMaxPerSeat: Infinity, groupMaxPerSeat: Infinity } }, link);
        if (probe) row.eligible++;
        if (probe && (!summary.cheapestPerSeat || probe.perSeat < summary.cheapestPerSeat.perSeat)) {
          summary.cheapestPerSeat = { date, perSeat: probe.perSeat };
        }
      }
      summary.seen[date] = row;
    } catch (e) {
      if (e instanceof SourceError) {
        await problem(env, today, "serpapi", "Live flight search failed", e.message);
        summary.problems.push(e.message);
        break; // a bad key or quota won't fix itself mid-run
      }
      throw e;
    }
  }
  summary.serpapiUsedThisMonth = used;
  summary.matches = matches.length;

  // 4. Alert only on new matches (or a lower price than last time).
  for (const m of matches.sort((a, b) => a.perSeat - b.perSeat)) {
    const key = `sent:${m.date}:${m.flightNumbers.join("+").replace(/\s+/g, "")}`;
    const prev = Number((await env.FW.get(key)) ?? 0);
    if (prev && (!cfg.realertOnPriceDrop || m.perSeat >= prev)) continue;
    try {
      await send(env, alertText(m, cfg, prev ? prev - m.perSeat : undefined));
    } catch (e) {
      summary.problems.push(String(e));
      break;
    }
    summary.alerted++;
    // Forget it a day after the flight date.
    const ttl = Math.max(60, Math.round((Date.parse(m.date + "T00:00:00+05:30") - Date.now()) / 1000) + 86400);
    await env.FW.put(key, String(m.perSeat), { expirationTtl: ttl });
  }

  return save(env, summary);
}

async function save(env: Env, summary: object) {
  await env.FW.put("last", JSON.stringify(summary));
  return summary;
}

/** Sends a ⚠️ message at most once a day per problem type. */
async function problem(env: Env, today: string, type: string, title: string, detail: string) {
  const key = `err:${type}:${today}`;
  if (await env.FW.get(key)) return;
  await env.FW.put(key, "1", { expirationTtl: 60 * 60 * 48 });
  try {
    await send(env, problemText(title, detail));
  } catch {
    /* Telegram itself is down; nothing else to tell. */
  }
}
