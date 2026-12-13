import type { Config, Env, Match } from "./types";
import { SourceError } from "./sources";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const dur = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
const day = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function send(env: Env, html: string) {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: html, parse_mode: "HTML", disable_web_page_preview: true }),
  });
  if (!res.ok) throw new SourceError("telegram", `HTTP ${res.status} ${await res.text()}`);
}

export function alertText(m: Match, cfg: Config, priceDrop?: number) {
  const route = `${cfg.route.from} ${m.dep} → ${cfg.route.to} ${m.arr}`;
  const how = m.kind === "nonstop" ? "Nonstop" : `Same plane, ${m.stop!.minutes}m stop at ${m.stop!.airport}`;
  const ruleLine = m.rules.includes("group")
    ? `matches Rule 2 (group &lt; ${inr(cfg.rules.groupMaxPerSeat)}/person)`
    : `matches Rule 1 (solo &lt; ${inr(cfg.rules.soloMaxPerSeat)})`;
  const p = cfg.party;
  const party = `${p.adults} adults${p.children ? ` + ${p.children} child` : ""}${p.infantsOnLap ? ` + ${p.infantsOnLap} infant` : ""}`;
  return [
    `✈️ <b>${m.rules.includes("group") ? "Group" : "Solo"} fare ${inr(m.perSeat)}/person: ${m.kind === "nonstop" ? "nonstop" : "same plane"} ${esc(m.airline)} ${esc(m.flightNumbers.join(" / "))}</b>`,
    priceDrop ? `📉 Down ${inr(priceDrop)}/person since the last alert` : "",
    "",
    `📅 ${day(m.date)}`,
    `🛫 ${route} · ${dur(m.durationMin)} · ${esc(how)}`,
    `👨‍👩‍👧‍👦 ${party}: ${inr(m.familyTotal)} total`,
    `💺 ≈ ${inr(m.perSeat)} per seat · ${ruleLine}`,
    "",
    `🔗 <a href="${esc(m.link)}">View on Google Flights</a>`,
    `<i>Fares change fast. Check before booking.</i>`,
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");
}

export function problemText(what: string, detail: string) {
  return `⚠️ <b>Flight Watch problem: ${esc(what)}</b>\n${esc(detail.slice(0, 300))}\n\nNo alerts can be trusted until this is fixed.`;
}
