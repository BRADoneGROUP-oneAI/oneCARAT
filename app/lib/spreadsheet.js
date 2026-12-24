import { metalLabel } from "./metals.js";
import { parseSetup } from "./setup.js";
import { parseSizeRule } from "./sizing.js";

// One row per variant. `names` are the other headings we accept, so sheets
// from similar tools can be brought in without renaming columns.
export const COLUMNS = [
  { key: "productId", header: "Product ID", width: 18, fixed: true },
  { key: "variantId", header: "Variant ID", width: 18, fixed: true },
  {
    key: "productTitle",
    header: "Product",
    width: 34,
    fixed: true,
    names: ["Product Title"],
  },
  {
    key: "variantTitle",
    header: "Variant",
    width: 26,
    fixed: true,
    names: ["Variant Title"],
  },
  { key: "sku", header: "SKU", width: 16, fixed: true },
  { key: "metal", header: "Metal", width: 11, names: ["Metal Type"] },
  { key: "purity", header: "Gold purity", width: 11, names: ["Purity"] },
  {
    key: "weight",
    header: "Metal weight (g)",
    width: 15,
    names: ["Metal Weight", "Weight"],
  },
  {
    key: "extraMetals",
    header: "Extra metals",
    width: 22,
    names: ["Additional Metals"],
  },
  {
    key: "making",
    header: "Making charge",
    width: 14,
    names: ["Making Charges", "Labor Charges", "Labour Charges"],
  },
  {
    key: "makingFixed",
    header: "Fixed making charge",
    width: 18,
    names: ["Fixed Making Charges"],
  },
  {
    key: "makingDiscountPct",
    header: "Making discount %",
    width: 16,
    names: ["Making Charges Discount"],
  },
  { key: "wastagePct", header: "Wastage %", width: 11, names: ["Wastage"] },
  { key: "diamondPrice", header: "Diamond price", width: 14 },
  {
    key: "diamondDiscountPct",
    header: "Diamond discount %",
    width: 17,
    names: ["Diamond Discount"],
  },
  { key: "moissanitePrice", header: "Moissanite price", width: 16 },
  { key: "gemstonePrice", header: "Gemstone price", width: 15 },
  {
    key: "stones",
    header: "Stones",
    width: 30,
    names: ["Stone Configuration"],
  },
  {
    key: "shipping",
    header: "Shipping",
    width: 11,
    names: ["Shipping Charges"],
  },
  {
    key: "misc",
    header: "Other charges",
    width: 14,
    names: ["Misc. Charges", "Misc Charges", "Miscellaneous Charges"],
  },
  { key: "markupPct", header: "Markup %", width: 11, names: ["Markup"] },
  { key: "taxPct", header: "Tax %", width: 9, names: ["Tax"] },
  {
    key: "compareAtPct",
    header: "Compare-at margin %",
    width: 18,
    names: ["Compare At Price Margin"],
  },
  {
    key: "bottomPrice",
    header: "Lowest selling price",
    width: 18,
    names: ["Bottom Selling Price"],
  },
  { key: "notes", header: "Notes", width: 24, names: ["Remarks"] },
  // Size pricing belongs to the product: every row of a product repeats it.
  { key: "sizeOption", header: "Size option", width: 14, product: true },
  { key: "sizeStart", header: "Starting size", width: 13, product: true },
  { key: "sizeStep", header: "Add per size", width: 13, product: true },
  { key: "sizeSmaller", header: "Smaller sizes", width: 14, product: true },
  {
    key: "sizeFromStart",
    header: "Price from starting size",
    width: 22,
    product: true,
  },
];

const SMALLER_WORDS = { same: "Same price", lower: "Lower price" };

export function sizeRuleToRow(rule) {
  return rule
    ? {
        sizeOption: rule.option,
        sizeStart: rule.start,
        sizeStep: rule.step,
        sizeSmaller: SMALLER_WORDS[rule.smaller],
        sizeFromStart: rule.fromStart ? "Yes" : "No",
      }
    : {};
}

// Returns undefined when the row's size cells are all blank, which leaves the
// product's saved rule as it is. Otherwise { rule, errors }, where a null rule
// (blank amount per size) removes it.
function readSizeRule(row) {
  const cells = [
    "sizeOption",
    "sizeStart",
    "sizeStep",
    "sizeSmaller",
    "sizeFromStart",
  ];
  if (cells.every((key) => String(row[key] ?? "").trim() === ""))
    return undefined;
  const smaller = String(row.sizeSmaller ?? "")
    .trim()
    .toLowerCase();
  return parseSizeRule({
    option: row.sizeOption,
    start: row.sizeStart,
    step: row.sizeStep,
    smaller: smaller.startsWith("lower") ? "lower" : "same",
    fromStart: /^(y|true|1)/i.test(String(row.sizeFromStart ?? "").trim()),
  });
}

// Ignores case, spaces, punctuation and anything in brackets.
const simplify = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]/g, "");

const BY_HEADER = new Map(
  COLUMNS.flatMap((column) =>
    [column.header, ...(column.names ?? [])].map((name) => [
      simplify(name),
      column.key,
    ]),
  ),
);

// Matches a heading row to columns. Returns { index: key }, or an error.
export function matchHeaders(headers) {
  const columns = {};
  headers.forEach((header, index) => {
    const key = BY_HEADER.get(simplify(header));
    if (key && !Object.values(columns).includes(key)) columns[index] = key;
  });
  const found = new Set(Object.values(columns));
  const missing = COLUMNS.filter(
    (column) =>
      ["variantId", "metal", "weight"].includes(column.key) &&
      !found.has(column.key),
  ).map((column) => column.header);
  return missing.length
    ? { error: `These columns are missing: ${missing.join(", ")}` }
    : { columns };
}

export function setupToRow(setup) {
  return {
    ...setup,
    metal: setup.metal ? metalLabel(setup.metal) : null,
    purity: setup.purity ? `${setup.purity}K` : null,
    extraMetals: setup.extraMetals
      .map((part) =>
        [metalLabel(part.metal), part.purity && `${part.purity}K`, part.weight]
          .filter(Boolean)
          .join("/"),
      )
      .join(", "),
    stones: setup.stones
      .map((stone) => [stone.code, stone.weight, stone.count].join("/"))
      .join(", "),
  };
}

const split = (text, separator) =>
  String(text ?? "")
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);

// Metal and purity can be guessed from the name when the sheet is made, so a
// row with nothing else has not been filled in yet.
const NOT_DETAILS = new Set(["metal", "purity", "notes"]);

// Returns { variantId, blank, setup, errors } for one spreadsheet row.
export function readRow(row, options) {
  const raw = {
    ...row,
    // "Gold/18K/2.5" or "Silver/3"
    extraMetals: split(row.extraMetals, ",").map((text) => {
      const parts = split(text, "/");
      return parts.length > 2
        ? { metal: parts[0], purity: parts[1], weight: parts[2] }
        : { metal: parts[0], weight: parts[1] };
    }),
    // "RD-VVS/0.25/2", or just "RD-VVS" to use the stone's own weight and
    // count. Blank parts are kept in place, so "RD-VVS//2" sets the count.
    stones: split(row.stones, ",").map((text) => {
      const [code, weight, count] = text.split("/").map((part) => part.trim());
      return { code, weight, count };
    }),
  };
  const id = /(\d+)$/.exec(String(row.variantId ?? "").trim());
  const details = COLUMNS.filter(
    (column) =>
      !column.fixed && !column.product && !NOT_DETAILS.has(column.key),
  );
  const blank = details.every(
    (column) => String(row[column.key] ?? "").trim() === "",
  );
  const { setup, errors } = parseSetup(raw, options);
  const size = readSizeRule(row);
  if (size && Object.keys(size.errors).length)
    errors.size = `Size pricing: ${Object.values(size.errors).join(". ")}`;
  if (!id) errors.variantId = "The variant ID is missing";
  if (!blank) {
    if (!setup.metal && !errors.metal) errors.metal = "Add the metal";
    if (setup.metal === "gold" && !setup.purity && !errors.purity)
      errors.purity = "Add the gold purity";
    if (!setup.weight && !errors.weight) errors.weight = "Add the metal weight";
  }
  return {
    variantId: id ? `gid://shopify/ProductVariant/${id[1]}` : null,
    blank,
    setup,
    sizeRule: size?.rule,
    errors,
  };
}
