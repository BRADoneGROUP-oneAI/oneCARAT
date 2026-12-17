import "../env.server.js";
import db from "../db.server.js";
import { settingsForPlan } from "../lib/plans.js";
import { resolveRates } from "../lib/rates.js";

const ENDPOINT = "https://api.metals.dev/v1/latest";
const BASE = "INR";

// Never ask metals.dev more often than this, whatever a store requests. Every
// store shares the same saved response, so cost does not grow with stores.
const MIN_MINUTES = Number(process.env.METALS_DEV_MIN_MINUTES) || 25;

let pending = null;

export class RateError extends Error {}

export function latestSnapshot() {
  return db.rateSnapshot.findFirst({ orderBy: { fetchedAt: "desc" } });
}

// Rates for showing calculated prices: the ones last used, or live rates when
// the store has not updated prices yet.
export async function displayRates(shop, plan) {
  if (shop.currentRates.gold24 > 0)
    return { rates: shop.currentRates, live: false };
  const snapshot = await latestSnapshot();
  if (!snapshot) return { rates: {}, live: true };
  const { rates } = resolveRates({
    snapshot,
    settings: settingsForPlan(shop.settings, plan),
    currency: shop.currency,
  });
  return { rates, live: true };
}

// Returns a saved response when it is recent enough, otherwise fetches one.
export async function getSnapshot({ maxAgeMinutes = 60 } = {}) {
  const saved = await latestSnapshot();
  const maxAge = Math.max(maxAgeMinutes, MIN_MINUTES) * 60 * 1000;
  if (saved && Date.now() - saved.fetchedAt.getTime() < maxAge) return saved;
  pending ??= fetchSnapshot().finally(() => {
    pending = null;
  });
  return pending;
}

async function fetchSnapshot() {
  const key = process.env.METALS_DEV_API_KEY;
  if (!key) {
    throw new RateError(
      "The metals.dev key is missing. Add METALS_DEV_API_KEY to the app's settings.",
    );
  }

  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({ api_key: key, currency: BASE, unit: "g" });

  let body;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    body = await response.json();
  } catch {
    // The original error can contain the URL, and the URL contains the key.
    throw new RateError("Could not reach metals.dev for live rates.");
  }
  if (body.status !== "success" || !body.metals) {
    const code = body.error_code ? ` (code ${Number(body.error_code)})` : "";
    throw new RateError(
      Number(body.error_code) === 1203
        ? "The metals.dev monthly limit has been used up."
        : `metals.dev did not return rates${code}.`,
    );
  }

  const ratesAt = new Date(body.timestamps?.metal ?? NaN);
  const snapshot = await db.rateSnapshot.create({
    data: {
      base: BASE,
      metals: body.metals,
      currencies: body.currencies ?? {},
      ratesAt: Number.isNaN(ratesAt.getTime()) ? new Date(0) : ratesAt,
    },
  });
  await db.rateSnapshot.deleteMany({
    where: { fetchedAt: { lt: new Date(Date.now() - 30 * 86400 * 1000) } },
  });
  return snapshot;
}
