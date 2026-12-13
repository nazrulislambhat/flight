# Flight Watch

A Cloudflare Worker that checks BLR → SXR flights once a day and sends a Telegram message **only** when a flight matches the rules in `config.json`.

1. **Scan:** Travelpayouts (Aviasales) Data API ranks the dates in the window by their cheapest cached direct fare.
2. **Live check:** SerpApi Google Flights searches the most promising dates (plus a rotation, so every date gets checked) for the whole family.
3. **Rules:** nonstop, or the same plane with a stop of 60 min or less; journey within the time limit; per seat under the solo or group limit.
4. **Alert:** Telegram, with the date, flight number, times, duration, per-seat price and family total. The same flight is never sent twice unless its price drops.

## Settings
Edit `config.json` (route, dates, passengers, price limits, stop rules, search budget). Pushing to `main` redeploys.

## Secrets (Cloudflare dashboard → Worker → Settings → Variables and Secrets)
`SERPAPI_KEY`, `TRAVELPAYOUTS_TOKEN`, `TELEGRAM_BOT_TOKEN`, and `RUN_KEY` (any long random string, used for manual runs).

## Endpoints
- `/status`: the last run's summary
- `/test?key=RUN_KEY`: send a Telegram test message
- `/run?key=RUN_KEY`: run a check now

## Develop
`npm install`, `npm test`, `npm run typecheck`, `npm run dev`
