import { roundTo, toNumber } from "./numbers.js";

// Prices that change with ring size: (size - starting size) x amount per size.
// Safe to import from both the server and the browser.

export const SMALLER = [
  { id: "same", label: "Same price as the starting size" },
  { id: "lower", label: "Lower the price" },
];

// Reads a size such as "7", "7.5", "Size 7" or "7 US". Anything else is NaN.
export function readSize(text) {
  const match =
    /^\s*(?:size\s*)?(\d+(?:\.\d+)?)\s*(?:us|uk|in|inch|mm)?\s*$/i.exec(
      String(text ?? ""),
    );
  return match ? Number(match[1]) : NaN;
}

// Cleans the product page form or a spreadsheet row.
// A blank amount per size means the product has no size pricing.
export function parseSizeRule(raw) {
  const errors = {};
  const step = toNumber(raw.step);
  if (step === null) return { rule: null, errors };

  const option = String(raw.option ?? "").trim();
  if (!option) errors.option = "Choose the option that holds the size";
  const start = toNumber(raw.start);
  if (start === null || Number.isNaN(start) || start < 0 || start > 1000)
    errors.start = "Enter the starting size as a number";
  if (Number.isNaN(step) || step < 0 || step > 1e9)
    errors.step = "Enter the amount per size as a number of 0 or more";
  if (Object.keys(errors).length) return { rule: null, errors };

  return {
    rule: {
      option: option.slice(0, 100),
      start,
      step,
      smaller: SMALLER.some((choice) => choice.id === raw.smaller)
        ? raw.smaller
        : "same",
      // Price every size from the starting size's details, so sizes differ
      // only by the amount per size
      fromStart: [true, "true", "on", "yes"].includes(
        typeof raw.fromStart === "string"
          ? raw.fromStart.trim().toLowerCase()
          : raw.fromStart,
      ),
    },
    errors,
  };
}

// The charge for one variant, GST included. `selectedOptions` is Shopify's
// [{ name, value }]. Returns { amount } or { problem }.
export function sizeChargeFor(rule, selectedOptions) {
  if (!rule) return { amount: 0 };
  const name = rule.option.trim().toLowerCase();
  const option = (selectedOptions ?? []).find(
    (item) => item.name.trim().toLowerCase() === name,
  );
  if (!option)
    return {
      problem: `This variant has no "${rule.option}" option. Check the size pricing on the product.`,
    };
  const size = readSize(option.value);
  if (Number.isNaN(size))
    return {
      problem: `The size "${option.value}" is not a number, so the size charge can't be worked out.`,
    };
  const steps = size - rule.start;
  if (steps < 0 && rule.smaller !== "lower") return { amount: 0 };
  return { amount: roundTo(steps * rule.step, 0.01) };
}

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Which variant's details price this one. Normally its own; with `fromStart`,
// the variant with the same other options (metal, colour) at the starting
// size. `variants` are the product's [{ id, selectedOptions }].
// Returns { id } or { problem }.
export function startingVariant(rule, variant, variants) {
  if (!rule?.fromStart) return { id: variant.id };
  const others = (options) =>
    options
      .filter((option) => !sameName(option.name, rule.option))
      .map((option) => `${option.name.trim().toLowerCase()}=${option.value}`)
      .sort()
      .join("|");
  const sizeOf = (options) =>
    readSize(
      options.find((option) => sameName(option.name, rule.option))?.value,
    );
  const key = others(variant.selectedOptions ?? []);
  const base = variants.find(
    (item) =>
      others(item.selectedOptions ?? []) === key &&
      sizeOf(item.selectedOptions ?? []) === rule.start,
  );
  return base
    ? { id: base.id }
    : {
        problem: `There is no size ${rule.start} variant with the same other options to take the details from.`,
      };
}
