import { KARATS, METAL_IDS } from "./metals.js";
import { toNumber } from "./numbers.js";

// The pricing details a merchant enters for one variant.
// A blank number is null, which means "use the store default" where there is
// one. A typed 0 means zero.
export const NUMBER_FIELDS = {
  weight: { label: "Metal weight", max: 100000 },
  making: { label: "Making charge", max: 1e9 },
  makingFixed: { label: "Fixed making charge", max: 1e9 },
  wastagePct: { label: "Wastage %", max: 100 },
  diamondPrice: { label: "Diamond price", max: 1e10 },
  moissanitePrice: { label: "Moissanite price", max: 1e10 },
  gemstonePrice: { label: "Gemstone price", max: 1e10 },
  makingDiscountPct: { label: "Making discount %", max: 100 },
  diamondDiscountPct: { label: "Diamond discount %", max: 100 },
  shipping: { label: "Shipping", max: 1e9 },
  misc: { label: "Other charges", max: 1e9 },
  markupPct: { label: "Markup %", max: 1000 },
  taxPct: { label: "Tax %", max: 100 },
  compareAtPct: { label: "Compare-at margin %", max: 1000 },
  bottomPrice: { label: "Lowest selling price", max: 1e10 },
};

export function emptySetup() {
  return {
    metal: null,
    purity: null,
    ...Object.fromEntries(
      Object.keys(NUMBER_FIELDS).map((field) => [field, null]),
    ),
    extraMetals: [],
    stones: [],
    notes: "",
  };
}

// Cleans raw input and returns { setup, errors }. `errors` maps a field to a
// message a merchant can act on.
// `stones` (the shop's stones by code) fills a stone row's blank carat weight
// and count from the stone itself.
export function parseSetup(raw, { stoneCodes, stones } = {}) {
  if (!stoneCodes && stones) stoneCodes = new Set(Object.keys(stones));
  const setup = emptySetup();
  const errors = {};

  const metal = String(raw.metal ?? "")
    .trim()
    .toLowerCase();
  if (metal) {
    if (METAL_IDS.includes(metal)) setup.metal = metal;
    else errors.metal = "Metal must be Gold, Silver, Platinum or Palladium";
  }

  if (setup.metal === "gold") {
    const purity = parsePurity(raw.purity);
    if (Number.isNaN(purity))
      errors.purity = `Gold purity must be one of ${KARATS.join("K, ")}K`;
    else setup.purity = purity;
  }

  for (const [field, rule] of Object.entries(NUMBER_FIELDS)) {
    const value = toNumber(raw[field]);
    if (value === null) continue;
    if (Number.isNaN(value)) errors[field] = `${rule.label} must be a number`;
    else if (value < 0) errors[field] = `${rule.label} can't be below 0`;
    else if (value > rule.max) errors[field] = `${rule.label} is too high`;
    else setup[field] = value;
  }

  for (const row of raw.extraMetals ?? []) {
    const rowMetal = String(row.metal ?? "")
      .trim()
      .toLowerCase();
    const weight = toNumber(row.weight);
    if (!rowMetal && weight === null) continue;
    const purity = rowMetal === "gold" ? parsePurity(row.purity) : null;
    if (!METAL_IDS.includes(rowMetal))
      errors.extraMetals = "Each extra metal needs a metal type";
    else if (rowMetal === "gold" && !purity)
      errors.extraMetals = "Each extra gold part needs a purity";
    else if (!(weight > 0))
      errors.extraMetals = "Each extra metal needs a weight above 0";
    else setup.extraMetals.push({ metal: rowMetal, purity, weight });
  }

  for (const row of raw.stones ?? []) {
    const code = String(row.code ?? "").trim();
    const stone = stones?.[code];
    const weight =
      toNumber(row.weight) ?? (code ? (stone?.weight ?? null) : null);
    const count =
      toNumber(row.count) ??
      (stone?.placement === "side" && stone.stoneCount ? stone.stoneCount : 1);
    if (!code && weight === null) continue;
    if (!code) errors.stones = "Choose a stone for each stone row";
    else if (stoneCodes && !stoneCodes.has(code))
      errors.stones = `There is no stone called "${code}"`;
    // The weight is optional: without one the stone is listed but adds
    // nothing to the price
    else if (weight !== null && !(weight > 0))
      errors.stones = `Enter a carat weight above 0 for ${code}`;
    else if (!(Number.isInteger(count) && count > 0))
      errors.stones = `Enter a whole number of stones for ${code}`;
    else setup.stones.push({ code, weight, count });
  }

  setup.notes = String(raw.notes ?? "")
    .trim()
    .slice(0, 500);
  return { setup, errors };
}

// Accepts 18, "18", "18K", "18 KT". Blank is null, anything else is NaN.
export function parsePurity(value) {
  const text = String(value ?? "").trim();
  if (text === "") return null;
  const match = /^(\d{1,2})\s*(k|kt|karat|carat)?$/i.exec(text);
  const karat = match ? Number(match[1]) : NaN;
  return KARATS.includes(karat) ? karat : NaN;
}

// What still has to be filled in before a price can be worked out.
export function setupGaps(setup) {
  const gaps = [];
  if (!setup?.metal) gaps.push("metal");
  if (setup?.metal === "gold" && !setup.purity) gaps.push("gold purity");
  if (!(setup?.weight > 0)) gaps.push("metal weight");
  return gaps;
}

export const isReady = (setup) => setupGaps(setup).length === 0;

// Reads the variant form. Repeating rows are named like "stone.3.code".
export function setupFromForm(formData) {
  const raw = { extraMetals: [], stones: [] };
  const rows = { stone: new Map(), extra: new Map() };
  for (const [name, value] of formData.entries()) {
    const row = /^(stone|extra)\.(\d+)\.(\w+)$/.exec(name);
    if (row) {
      const group = rows[row[1]];
      if (!group.has(row[2])) group.set(row[2], {});
      group.get(row[2])[row[3]] = value;
    } else {
      raw[name] = value;
    }
  }
  raw.stones = [...rows.stone.values()];
  raw.extraMetals = [...rows.extra.values()];
  return raw;
}

// Guesses metal and purity from words such as "18K Yellow Gold". Weight is
// never guessed: Shopify's weight is for shipping, not for the metal.
export function guessMetal(...texts) {
  const text = texts.filter(Boolean).join(" ");
  const karat = /(?:^|[^\d.])(24|22|21|18|14|10|9|8)\s?(?:k|kt|karat)\b/i.exec(
    text,
  );
  if (karat) return { metal: "gold", purity: Number(karat[1]) };
  if (/\bplatinum\b|\bpt\s?950\b/i.test(text))
    return { metal: "platinum", purity: null };
  if (/\bpalladium\b/i.test(text)) return { metal: "palladium", purity: null };
  if (/\bsilver\b|\b925\b/i.test(text))
    return { metal: "silver", purity: null };
  return { metal: null, purity: null };
}

// One variant's details copied onto another. With `keepMetal`, the target keeps
// its own metal and purity, read from its name when it is not set up yet, so
// copying from 18K never turns a 14K variant into 18K.
export function copySetup(source, target, { keepMetal }) {
  const own = target.setup?.metal
    ? target.setup
    : guessMetal(target.title, target.productTitle);
  if (!keepMetal || !own.metal) return { ...source };
  return { ...source, metal: own.metal, purity: own.purity };
}
