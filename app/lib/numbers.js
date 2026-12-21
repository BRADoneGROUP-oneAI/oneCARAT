// Reads a number from a form, spreadsheet or JSON value.
// Returns null for blank, and NaN for text that is not a number.
export function toNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  const text = String(value).trim();
  if (text === "") return null;
  const plain = text.replace(/,/g, "");
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(plain)
    ? Number(plain)
    : NaN;
}

// Rounds to the nearest step (0.01, 1, 10, 100...), halves away from zero.
// The small nudge stops values such as 1.005 rounding down because of how
// computers store decimals.
export function roundTo(value, step = 0.01) {
  if (!Number.isFinite(value)) return value;
  const scaled = value / step;
  const rounded =
    Math.sign(scaled) * Math.round(Math.abs(scaled) * (1 + 1e-12) + 1e-9);
  return Number((rounded * step).toFixed(6));
}

export function roundDecimals(value, decimals = 2) {
  return roundTo(value, 10 ** -decimals);
}

export function formatMoney(value, currency, decimals) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)))
    return "–";
  const number = Number(value);
  const digits = decimals ?? (Number.isInteger(number) ? 0 : 2);
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(number);
}

// Counts (variants, rows, plan limits) use international grouping, 100,000,
// for every store. Money keeps its currency's own grouping (lakh for INR).
export const formatCount = (count) => Number(count).toLocaleString("en-US");

export const plural = (count, word) =>
  `${formatCount(count)} ${word}${count === 1 ? "" : "s"}`;
