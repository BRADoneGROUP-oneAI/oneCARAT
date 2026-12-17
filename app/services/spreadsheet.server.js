import ExcelJS from "exceljs";
import db from "../db.server.js";
import { parseCsv, toCsv } from "../lib/csv.js";
import { plural } from "../lib/numbers.js";
import { emptySetup, guessMetal } from "../lib/setup.js";
import {
  COLUMNS,
  matchHeaders,
  readRow,
  setupToRow,
  sizeRuleToRow,
} from "../lib/spreadsheet.js";
import { saveSetups, stonesByCode } from "./setups.server.js";
import { saveSizeRule, sizeRulesFor } from "./sizeRules.server.js";

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_ROWS = 60000;

const EXPORT_PRODUCTS = `#graphql
  query ExportProducts($after: String, $query: String) {
    products(first: 25, after: $after, query: $query, sortKey: ID) {
      nodes {
        id
        title
        variants(first: 100) {
          nodes {
            id
            title
            sku
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }`;

const MORE_VARIANTS = `#graphql
  query MoreVariants($id: ID!, $after: String) {
    product(id: $id) {
      variants(first: 250, after: $after) {
        nodes {
          id
          title
          sku
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }`;

const IMPORT_VARIANTS = `#graphql
  query ImportVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        title
        sku
        product {
          id
          title
          variantsCount {
            count
          }
        }
      }
    }
  }`;

const idNumber = (gid) => gid.split("/").pop();

// Shopify search text for the export filters.
export function exportQuery({ tag, notTag, type, vendor, status } = {}) {
  const quote = (text) => `"${String(text).replace(/["\\]/g, "")}"`;
  return [
    tag && `tag:${quote(tag)}`,
    notTag && `-tag:${quote(notTag)}`,
    type && `product_type:${quote(type)}`,
    vendor && `vendor:${quote(vendor)}`,
    status &&
      ["active", "draft", "archived"].includes(status) &&
      `status:${status}`,
  ]
    .filter(Boolean)
    .join(" ");
}

async function* storeProducts(gql, query) {
  let after = null;
  do {
    const { products } = await gql(EXPORT_PRODUCTS, {
      after,
      query: query || null,
    });
    for (const product of products.nodes) {
      const variants = [...product.variants.nodes];
      let page = product.variants.pageInfo;
      while (page.hasNextPage) {
        const more = await gql(MORE_VARIANTS, {
          id: product.id,
          after: page.endCursor,
        });
        variants.push(...more.product.variants.nodes);
        page = more.product.variants.pageInfo;
      }
      yield { id: product.id, title: product.title, variants };
    }
    after = products.pageInfo.hasNextPage ? products.pageInfo.endCursor : null;
  } while (after);
}

function newSheet() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Variants", {
    views: [{ state: "frozen", ySplit: 1, xSplit: 4 }],
  });
  return { workbook, sheet };
}

// Builds a sheet of variants with any details already saved.
// params: { mode: "all" | "ready" | "missing", filters, guess, format: "xlsx" | "csv" }
export async function runExport({ job, shop, plan, gql, progress }) {
  if (!plan.spreadsheet)
    return {
      status: "failed",
      message: `Excel and CSV export is not part of the ${plan.label} plan.`,
    };

  const { mode = "all", filters, guess, format = "xlsx" } = job.params;
  const saved = new Map(
    (await db.variantSetup.findMany({ where: { shop: shop.shop } })).map(
      (row) => [row.variantId, row],
    ),
  );
  const sizeRules = await sizeRulesFor(shop.shop);
  const lines = [];

  let rows = 0;
  let products = 0;
  for await (const product of storeProducts(gql, exportQuery(filters))) {
    products += 1;
    for (const variant of product.variants) {
      const row = saved.get(variant.id);
      const ready = Boolean(row?.ready);
      if ((mode === "ready" && !ready) || (mode === "missing" && ready))
        continue;
      const setup = { ...emptySetup(), ...(row?.setup ?? {}) };
      if (guess && !setup.metal)
        Object.assign(setup, guessMetal(variant.title, product.title));
      lines.push({
        ...setupToRow(setup),
        ...sizeRuleToRow(sizeRules.get(product.id)),
        productId: idNumber(product.id),
        variantId: idNumber(variant.id),
        productTitle: product.title,
        variantTitle: variant.title === "Default Title" ? "" : variant.title,
        sku: variant.sku ?? "",
      });
      rows += 1;
    }
    if (products % 25 === 0) await progress({ progress: rows, total: 0 });
  }
  if (!rows)
    return { status: "failed", message: "No variants matched those choices." };

  const done = {
    status: "done",
    message: `${plural(rows, "variant")} exported`,
    result: { rows },
  };
  if (format === "csv")
    return {
      ...done,
      file: Buffer.from(toCsv(COLUMNS, lines), "utf8"),
      fileName: "metal-prices.csv",
    };
  const { workbook, sheet } = newSheet();
  sheet.columns = COLUMNS.map(({ key, header, width }) => ({
    key,
    header,
    width,
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.addRows(lines);
  return {
    ...done,
    file: Buffer.from(await workbook.xlsx.writeBuffer()),
    fileName: "metal-prices.xlsx",
  };
}

function cellValue(cell) {
  const value = cell.value;
  if (value === null || value === undefined) return null;
  if (typeof value === "object") {
    if ("result" in value) return value.result ?? null; // formula
    if ("richText" in value)
      return value.richText.map((part) => part.text).join("");
    if ("text" in value) return value.text; // link
    if ("error" in value) return String(value.error);
    if (value instanceof Date) return value.toISOString();
    return null;
  }
  // "18%" typed into a percent-formatted cell is stored as 0.18
  if (typeof value === "number" && /%/.test(cell.numFmt ?? ""))
    return Number((value * 100).toFixed(6));
  return value;
}

export const isCsv = (fileName) => /\.csv$/i.test(String(fileName ?? ""));

// The file as [{ number, values }], or { error }.
async function readTable(buffer, fileName) {
  if (isCsv(fileName)) {
    const table = parseCsv(buffer.toString("utf8")).map((values, index) => ({
      number: index + 1,
      // Undo the quote added on export to stop text running as a formula
      values: values.map((value) =>
        /^'[=+\-@]/.test(value) ? value.slice(1) : value,
      ),
    }));
    return { table };
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    return {
      error:
        "This file could not be opened. Save it as an Excel workbook (.xlsx) or a CSV file and try again.",
    };
  }
  const sheet = workbook.worksheets[0];
  const table = [];
  sheet?.eachRow((line, number) => {
    const values = [];
    line.eachCell({ includeEmpty: true }, (cell, column) => {
      values[column - 1] = cellValue(cell);
    });
    table.push({ number, values });
  });
  return { table };
}

// Reads an Excel or CSV file into checked rows. Returns { rows } or { error }.
export async function readSheet(buffer, { stoneCodes, fileName }) {
  const { table, error: unreadable } = await readTable(buffer, fileName);
  if (unreadable) return { error: unreadable };
  const blankLine = (line) =>
    line.values.every(
      (value) => value === null || value === undefined || value === "",
    );
  const lines = table.filter((line) => !blankLine(line));
  if (lines.length < 2) return { error: "The sheet has no variants in it." };
  if (lines.length > MAX_ROWS)
    return {
      error: `The sheet has more than ${MAX_ROWS.toLocaleString("en-IN")} rows. Split it into smaller files.`,
    };

  const [heading, ...body] = lines;
  const { columns, error } = matchHeaders(Array.from(heading.values));
  if (error) return { error };

  const rows = [];
  const seen = new Set();
  for (const line of body) {
    const raw = {};
    for (const [index, key] of Object.entries(columns))
      raw[key] = line.values[Number(index)] ?? null;
    if (Object.values(raw).every((value) => value === null || value === ""))
      continue;
    const row = {
      number: line.number,
      title: [raw.productTitle, raw.variantTitle].filter(Boolean).join(" / "),
      ...readRow(raw, { stoneCodes }),
    };
    if (row.variantId && seen.has(row.variantId))
      row.errors.variantId = "This variant appears more than once";
    seen.add(row.variantId);
    rows.push(row);
  }
  return { rows };
}

// Checks an uploaded sheet and keeps it ready to import. Nothing is saved to
// the catalogue until the merchant confirms.
export async function checkImport({ shop, plan, buffer, fileName }) {
  const stones = await stonesByCode(shop.shop);
  const { rows, error } = await readSheet(buffer, {
    stoneCodes: new Set(Object.keys(stones)),
    fileName,
  });
  if (error) return { error };

  const filled = rows.filter((row) => !row.blank);
  const bad = filled.filter((row) => Object.keys(row.errors).length);
  const good = filled.length - bad.length;
  if (!filled.length)
    return { error: "None of the rows have pricing details filled in." };

  const existing = new Set(
    (
      await db.variantSetup.findMany({
        where: { shop: shop.shop, ready: true },
        select: { variantId: true },
      })
    ).map((row) => row.variantId),
  );
  for (const row of filled) if (!bad.includes(row)) existing.add(row.variantId);
  if (existing.size > plan.variants)
    return {
      error: `This would set up ${existing.size.toLocaleString("en-IN")} variants. The ${plan.label} plan covers ${plan.variants.toLocaleString("en-IN")}.`,
    };

  await db.job.deleteMany({
    where: { shop: shop.shop, type: "import", status: "checked" },
  });
  const job = await db.job.create({
    data: {
      shop: shop.shop,
      type: "import",
      status: "checked",
      fileName,
      file: buffer,
      params: {},
      result: {
        good,
        blank: rows.length - filled.length,
        bad: bad.length,
        problems: bad.slice(0, 100).map((row) => ({
          row: row.number,
          title: row.title,
          problem: Object.values(row.errors).join(". "),
        })),
      },
    },
  });
  return { job: { id: job.id, result: job.result } };
}

// Saves the good rows from a checked sheet, then updates their prices.
export async function runImport({ job, shop, plan, gql, progress }) {
  if (!plan.spreadsheet)
    return {
      status: "failed",
      message: `Excel and CSV import is not part of the ${plan.label} plan.`,
      file: null,
    };

  const stones = await stonesByCode(shop.shop);
  const { rows, error } = await readSheet(Buffer.from(job.file), {
    stoneCodes: new Set(Object.keys(stones)),
    fileName: job.fileName,
  });
  if (error) return { status: "failed", message: error, file: null };
  const good = rows.filter(
    (row) => !row.blank && !Object.keys(row.errors).length,
  );
  await progress({ total: good.length, progress: 0 });

  // Product and variant details come from Shopify, not from the sheet, so a
  // wrong ID can never attach to another product.
  const products = new Map();
  let unknown = 0;
  for (let index = 0; index < good.length; index += 250) {
    const batch = good.slice(index, index + 250);
    const { nodes } = await gql(IMPORT_VARIANTS, {
      ids: batch.map((row) => row.variantId),
    });
    nodes.forEach((variant, position) => {
      if (!variant?.product) {
        unknown += 1;
        return;
      }
      const { id, title, variantsCount } = variant.product;
      if (!products.has(id))
        products.set(id, {
          product: { id, title, variants: variantsCount.count },
          items: [],
          sizeRules: [],
        });
      products.get(id).items.push({
        variantId: variant.id,
        variantTitle: variant.title,
        sku: variant.sku,
        setup: batch[position].setup,
      });
      if (batch[position].sizeRule !== undefined)
        products.get(id).sizeRules.push(batch[position].sizeRule);
    });
    await progress({ progress: Math.min(index + 125, good.length) });
  }

  let saved = 0;
  let sizeConflicts = 0;
  for (const { product, items, sizeRules } of products.values()) {
    await saveSetups({ shop: shop.shop, product, items });
    // Every row of a product must agree on its size pricing
    const different = new Set(sizeRules.map((rule) => JSON.stringify(rule)));
    if (different.size > 1) sizeConflicts += 1;
    else if (different.size === 1)
      await saveSizeRule({
        shop: shop.shop,
        productId: product.id,
        rule: sizeRules[0],
      });
    saved += items.length;
    if (saved % 500 < items.length) await progress({ progress: saved });
  }

  const productIds = [...products.keys()];
  const canPrice = saved > 0 && shop.currentRates.gold24 > 0;
  return {
    status: saved ? "done" : "failed",
    message: [
      `${plural(saved, "variant")} set up`,
      unknown && `${unknown.toLocaleString("en-IN")} not found in your store`,
      sizeConflicts &&
        `size pricing left as it was for ${plural(sizeConflicts, "product")} whose rows disagree`,
      saved &&
        !canPrice &&
        "set your metal rates on the dashboard to update prices",
    ]
      .filter(Boolean)
      .join(", "),
    result: { ...job.result, saved, unknown },
    file: null, // no longer needed
    ...(canPrice ? { next: { type: "update", params: { productIds } } } : {}),
  };
}
