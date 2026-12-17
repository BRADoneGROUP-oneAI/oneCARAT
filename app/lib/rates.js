import { METAL_IDS, KARATS, activeRateKeys, metalLabel } from "./metals.js";
import { roundDecimals } from "./numbers.js";

// The metals.dev field for each source.
const FIELDS = {
  ibja: { gold: "ibja_gold", silver: "ibja_silver" },
  mcx: { gold: "mcx_gold", silver: "mcx_silver" },
  lbma: {
    gold: "lbma_gold_pm",
    silver: "lbma_silver",
    platinum: "lbma_platinum_pm",
    palladium: "lbma_palladium_pm",
  },
  spot: {
    gold: "gold",
    silver: "silver",
    platinum: "platinum",
    palladium: "palladium",
  },
};

const usable = (value) => typeof value === "number" && value > 0;

// The market rate per gram for one metal in the store's currency, before any
// markup. Returns null when the chosen source has no rate. It never falls back
// to another source, because Indian and international rates differ by about 14%.
export function marketRate(snapshot, metal, source, currency) {
  const value = snapshot?.metals?.[FIELDS[source]?.[metal]];
  if (!usable(value)) return null;
  if (currency === snapshot.base) return value;
  const perUnit = snapshot.currencies?.[currency];
  return usable(perUnit) ? value / perUnit : null;
}

// Works out every rate the store uses from a live snapshot.
// `missing` lists the metals with no usable rate.
export function resolveRates({ snapshot, settings, currency }) {
  const rates = {};
  const missing = [];
  const floored = [];
  const locked = settings.lockedRates;

  for (const metal of METAL_IDS) {
    const key = metal === "gold" ? "gold24" : metal;
    let rate = locked[key] ?? null;

    if (rate === null) {
      const market = marketRate(
        snapshot,
        metal,
        settings.sources[metal],
        currency,
      );
      if (market === null) {
        missing.push(metal);
      } else {
        rate = market * (1 + settings.markups[metal] / 100);
        const floor = settings.floorsEnabled ? settings.floors[metal] : null;
        if (floor !== null && rate < floor) {
          rate = floor;
          floored.push(metal);
        }
        rate = roundDecimals(rate, settings.metalDecimals);
      }
    }
    if (rate !== null) rates[key] = rate;
  }

  return {
    rates: withPurities(rates, settings),
    missing,
    floored,
  };
}

// Adds 22K, 18K and so on from the 24K rate, keeping any the merchant locked.
export function withPurities(rates, settings) {
  const result = { ...rates };
  for (const karat of KARATS) {
    if (karat === 24) continue;
    const key = `gold${karat}`;
    if (!settings.purities[karat]?.enabled) {
      delete result[key];
    } else if (settings.lockedRates[key]) {
      result[key] = settings.lockedRates[key];
    } else if (usable(result.gold24)) {
      result[key] = roundDecimals(
        (result.gold24 * settings.purities[karat].percent) / 100,
        settings.metalDecimals,
      );
    }
  }
  return result;
}

// Compares new rates with the ones last published. Used to stop an automatic
// update when a rate looks wrong.
export function largestMove(previous, next) {
  let worst = null;
  for (const key of Object.keys(next)) {
    if (!usable(previous?.[key]) || !usable(next[key])) continue;
    const percent = ((next[key] - previous[key]) / previous[key]) * 100;
    if (!worst || Math.abs(percent) > Math.abs(worst.percent))
      worst = { key, percent };
  }
  return worst;
}

export const MAX_AUTOMATIC_MOVE_PERCENT = 10;
export const MAX_RATE_AGE_HOURS = 24;

// Why an automatic update should not go ahead, or null when it is safe.
// `review` is true when a person has to confirm before updates carry on. When
// it is false, the run is skipped and the next one tries again.
// `metalsInUse` limits the checks to metals the store actually sells.
export function automaticUpdateProblem({
  snapshot,
  resolved,
  previous,
  metalsInUse,
  settings,
  acceptMove = false,
  now = Date.now(),
}) {
  const missing = resolved.missing.filter((metal) => metalsInUse.has(metal));
  if (missing.length) {
    return {
      review: false,
      message: `No live rate came through for ${missing
        .map((metal) => metalLabel(metal).toLowerCase())
        .join(" and ")}. Prices were left as they are.`,
    };
  }

  const usesLive = [...metalsInUse].some(
    (metal) => !settings.lockedRates[metal === "gold" ? "gold24" : metal],
  );
  const age = now - new Date(snapshot?.ratesAt ?? 0).getTime();
  if (usesLive && !(age <= MAX_RATE_AGE_HOURS * 3600 * 1000)) {
    return {
      review: false,
      message: `The live rates are more than ${MAX_RATE_AGE_HOURS} hours old. Prices were left as they are.`,
    };
  }

  const inUse = Object.fromEntries(
    Object.entries(resolved.rates).filter(([key]) =>
      metalsInUse.has(key.startsWith("gold") ? "gold" : key),
    ),
  );
  const move = acceptMove ? null : largestMove(previous, inUse);
  if (move && Math.abs(move.percent) > MAX_AUTOMATIC_MOVE_PERCENT) {
    const label = metalLabel(move.key.startsWith("gold") ? "gold" : move.key);
    return {
      review: true,
      message: `The ${label.toLowerCase()} rate moved ${move.percent > 0 ? "up" : "down"} ${Math.abs(move.percent).toFixed(1)}% since the last update, which is unusual. Check it before prices change.`,
    };
  }
  return null;
}

// Checks rates a person typed on the dashboard.
export function parseTypedRates(values, settings) {
  const rates = {};
  const errors = {};
  for (const key of activeRateKeys(settings)) {
    const value = values[key];
    if (value === null || value === undefined) {
      if (key === "gold24") errors[key] = "Enter a rate";
      continue;
    }
    if (!Number.isFinite(value) || value <= 0) {
      errors[key] = "Enter a number above 0";
      continue;
    }
    rates[key] = value;
  }
  return { rates, errors };
}
