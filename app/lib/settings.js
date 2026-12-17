import { DEFAULT_PURITY_PERCENT, KARATS, METAL_IDS } from "./metals.js";
import { toNumber } from "./numbers.js";

export const RATE_SOURCES = {
  gold: [
    { id: "ibja", label: "IBJA (India)" },
    { id: "mcx", label: "MCX (India)" },
    { id: "lbma", label: "LBMA (London)" },
    { id: "spot", label: "International spot" },
  ],
  silver: [
    { id: "ibja", label: "IBJA (India)" },
    { id: "mcx", label: "MCX (India)" },
    { id: "lbma", label: "LBMA (London)" },
    { id: "spot", label: "International spot" },
  ],
  platinum: [
    { id: "spot", label: "International spot" },
    { id: "lbma", label: "LBMA (London)" },
  ],
  palladium: [
    { id: "spot", label: "International spot" },
    { id: "lbma", label: "LBMA (London)" },
  ],
};

export const INTERVALS = [
  { minutes: 30, label: "Every 30 minutes" },
  { minutes: 60, label: "Every hour" },
  { minutes: 120, label: "Every 2 hours" },
  { minutes: 240, label: "Every 4 hours" },
  { minutes: 360, label: "Every 6 hours" },
  { minutes: 720, label: "Every 12 hours" },
  { minutes: 1440, label: "Once a day" },
];

export const ROUNDING_STEPS = [0.01, 0.1, 1, 5, 10, 50, 100];

// Indian trade rates (IBJA) sit below what jewellers quote to customers. These
// starting markups come from comparing them with published retail rates on
// 16 Dec 2026. Each store can change them.
const INDIA_MARKUPS = { gold: 2.3, silver: 13, platinum: 40, palladium: 0 };

export function defaultSettings(currency = "INR") {
  const india = currency === "INR";
  return {
    sources: {
      gold: india ? "ibja" : "spot",
      silver: india ? "ibja" : "spot",
      platinum: "spot",
      palladium: "spot",
    },
    markups: india
      ? { ...INDIA_MARKUPS }
      : { gold: 0, silver: 0, platinum: 0, palladium: 0 },
    // Rates the merchant typed and locked. Automatic updates never change these.
    lockedRates: {},
    floorsEnabled: false,
    // Lowest rate per gram allowed for each metal (24K for gold).
    floors: { gold: null, silver: null, platinum: null, palladium: null },
    purities: Object.fromEntries(
      KARATS.map((karat) => [
        karat,
        {
          enabled: [24, 22, 18, 14, 9].includes(karat),
          percent: DEFAULT_PURITY_PERCENT[karat],
        },
      ]),
    ),
    metalDecimals: india ? 0 : 2,
    priceStep: india ? 1 : 0.01,
    makingUnit: "per_gram", // or "percent" of the metal value
    shippingUnit: "percent", // or "fixed"
    markupBase: "everything", // or "metal", "metal_making"
    taxEnabled: true,
    defaults: {
      taxPct: india ? 3 : 0,
      making: null,
      wastagePct: null,
      markupPct: null,
    },
    manageCompareAt: false,
    bottomPriceEnabled: false,
    breakup: {
      showRate: true,
      showMarkup: false,
      makingLabel: "Making charges",
      taxLabel: india ? "GST" : "Tax",
    },
    priceBarKeys: india
      ? ["gold24", "gold22", "gold18", "silver"]
      : ["gold24", "silver", "platinum", "palladium"],
  };
}

const oneOf = (value, allowed, fallback) =>
  allowed.includes(value) ? value : fallback;

const inRange = (value, min, max, fallback) => {
  const number = toNumber(value);
  return number !== null && number >= min && number <= max ? number : fallback;
};

// Merges saved settings over the defaults and drops anything invalid, so the
// rest of the app can rely on every field being present and sensible.
export function normalizeSettings(saved, currency) {
  const base = defaultSettings(currency);
  const input = saved && typeof saved === "object" ? saved : {};
  const perMetal = (group, read) =>
    Object.fromEntries(
      METAL_IDS.map((metal) => [
        metal,
        read(input[group]?.[metal], base[group][metal], metal),
      ]),
    );

  return {
    sources: perMetal("sources", (value, fallback, metal) =>
      oneOf(
        value,
        RATE_SOURCES[metal].map((source) => source.id),
        fallback,
      ),
    ),
    markups: perMetal("markups", (value, fallback) =>
      inRange(value, -50, 200, fallback),
    ),
    lockedRates: Object.fromEntries(
      Object.entries(input.lockedRates ?? {}).filter(
        ([key, value]) =>
          /^(gold\d+|silver|platinum|palladium)$/.test(key) &&
          typeof value === "number" &&
          value > 0,
      ),
    ),
    floorsEnabled: Boolean(input.floorsEnabled ?? base.floorsEnabled),
    floors: perMetal("floors", (value) => inRange(value, 0.000001, 1e9, null)),
    purities: Object.fromEntries(
      KARATS.map((karat) => {
        const value = input.purities?.[karat] ?? {};
        return [
          karat,
          {
            enabled:
              karat === 24 ||
              Boolean(value.enabled ?? base.purities[karat].enabled),
            percent:
              karat === 24
                ? 100
                : inRange(value.percent, 1, 100, base.purities[karat].percent),
          },
        ];
      }),
    ),
    metalDecimals: oneOf(
      Number(input.metalDecimals ?? base.metalDecimals),
      [0, 1, 2, 3, 4],
      base.metalDecimals,
    ),
    priceStep: oneOf(
      Number(input.priceStep ?? base.priceStep),
      ROUNDING_STEPS,
      base.priceStep,
    ),
    makingUnit: oneOf(
      input.makingUnit,
      ["per_gram", "percent"],
      base.makingUnit,
    ),
    shippingUnit: oneOf(
      input.shippingUnit,
      ["percent", "fixed"],
      base.shippingUnit,
    ),
    markupBase: oneOf(
      input.markupBase,
      ["everything", "metal", "metal_making"],
      base.markupBase,
    ),
    taxEnabled: Boolean(input.taxEnabled ?? base.taxEnabled),
    defaults: {
      taxPct: inRange(input.defaults?.taxPct, 0, 100, base.defaults.taxPct),
      making: inRange(input.defaults?.making, 0, 1e9, null),
      wastagePct: inRange(input.defaults?.wastagePct, 0, 100, null),
      markupPct: inRange(input.defaults?.markupPct, 0, 1000, null),
    },
    manageCompareAt: Boolean(input.manageCompareAt ?? base.manageCompareAt),
    bottomPriceEnabled: Boolean(
      input.bottomPriceEnabled ?? base.bottomPriceEnabled,
    ),
    breakup: {
      showRate: Boolean(input.breakup?.showRate ?? base.breakup.showRate),
      showMarkup: Boolean(input.breakup?.showMarkup ?? base.breakup.showMarkup),
      makingLabel:
        String(input.breakup?.makingLabel ?? "")
          .trim()
          .slice(0, 40) || base.breakup.makingLabel,
      taxLabel:
        String(input.breakup?.taxLabel ?? "")
          .trim()
          .slice(0, 40) || base.breakup.taxLabel,
    },
    priceBarKeys: Array.isArray(input.priceBarKeys)
      ? input.priceBarKeys
          .filter((key) => /^(gold\d+|silver|platinum|palladium)$/.test(key))
          .slice(0, 6)
      : base.priceBarKeys,
  };
}
