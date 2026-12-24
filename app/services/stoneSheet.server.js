// The stone spreadsheet: one row per weight range, grouped by Stone ID.
import ExcelJS from "exceljs";
import db from "../db.server.js";
import { toCsv } from "../lib/csv.js";
import {
  CUT_GRADES,
  FANCY_COLORS,
  STONE_CLARITIES,
  STONE_COLORS,
  STONE_KINDS,
  STONE_PLACEMENTS,
  STONE_SHAPES,
  stoneKind,
  stoneOptions,
} from "../lib/metals.js";
import { toNumber } from "../lib/numbers.js";
import {
  checkSlabs,
  checkStoneCode,
  normalizeStoneCode,
  readStoneDetails,
  readStoneWeight,
} from "../lib/stones.js";
import { readTable } from "./spreadsheet.server.js";

export const STONE_COLUMNS = [
  { key: "code", header: "Stone ID", width: 18 },
  { key: "title", header: "Name", width: 24 },
  { key: "kind", header: "Stone type", width: 20 },
  // Older sheets say "Main or side"
  {
    key: "placement",
    header: "Center or side",
    width: 14,
    names: ["Main or side"],
  },
  { key: "stoneCount", header: "Number of stones", width: 16 },
  { key: "weight", header: "Carat weight (each)", width: 18 },
  { key: "shape", header: "Shape", width: 14 },
  { key: "color", header: "Colour", width: 14 },
  { key: "clarity", header: "Clarity", width: 12 },
  { key: "cut", header: "Cut", width: 12 },
  { key: "from", header: "From ct", width: 10 },
  { key: "to", header: "To ct", width: 10 },
  { key: "price", header: "Price per ct", width: 14 },
];

const DETAIL_KEYS = [
  "title",
  "kind",
  "placement",
  "stoneCount",
  "weight",
  "shape",
  "color",
  "clarity",
  "cut",
];
const SLAB_KEYS = ["from", "to", "price"];
const REQUIRED = ["code", ...SLAB_KEYS];

const blank = (value) =>
  value === null || value === undefined || String(value).trim() === "";
const text = (value) => (blank(value) ? "" : String(value).trim());

export function stoneRows(stones) {
  const rows = [];
  for (const stone of stones) {
    const base = {
      code: stone.code,
      title: stone.title,
      kind: STONE_KINDS.find((kind) => kind.id === stone.kind)?.label ?? "",
      placement: stone.placement === "side" ? "Side" : "Center",
      stoneCount: stone.stoneCount ?? "",
      weight: stone.weight ?? "",
      shape: stone.shape,
      color: stone.color,
      clarity: stone.clarity,
      cut: stone.cut,
    };
    const slabs = [...(stone.slabs ?? [])].sort((a, b) => a.from - b.from);
    if (!slabs.length) rows.push({ ...base, from: "", to: "", price: "" });
    for (const slab of slabs) rows.push({ ...base, ...slab });
  }
  return rows;
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// "Natural diamond" or "natural-diamond" -> the id. Anything else is kept as
// typed so the rules report it.
function kindId(value) {
  const found = STONE_KINDS.find(
    (kind) => same(kind.id, value) || same(kind.label, value),
  );
  return found?.id ?? value;
}

// Center stones were called main stones before, and older sheets say so.
const OLD_CENTER = ["main", "main stone", "centre", "centre stone"];

function placementId(value) {
  if (!value) return "main";
  if (OLD_CENTER.some((word) => same(word, value))) return "main";
  const found = STONE_PLACEMENTS.find(
    (item) =>
      same(item.id, value) ||
      same(item.label, value) ||
      same(item.label.split(" ")[0], value),
  );
  return found?.id ?? null;
}

// Reads a stone file. `saved` is the shop's stones by code.
export async function readStoneSheet(buffer, { fileName, saved = {} }) {
  const { table, error: unreadable } = await readTable(buffer, fileName);
  if (unreadable) return { error: unreadable };
  const lines = table.filter((line) => !line.values.every(blank));
  if (lines.length < 2) return { error: "The sheet has no stones in it." };

  const [heading, ...body] = lines;
  const columns = {};
  heading.values.forEach((value, index) => {
    const column = STONE_COLUMNS.find((item) =>
      [item.header, ...(item.names ?? [])].some((name) =>
        same(name, text(value)),
      ),
    );
    if (column && !(column.key in columns)) columns[column.key] = index;
  });
  const missing = REQUIRED.filter((key) => !(key in columns));
  if (missing.length)
    return {
      error: `The sheet needs a column called ${missing
        .map((key) => `"${STONE_COLUMNS.find((c) => c.key === key).header}"`)
        .join(", ")}.`,
    };

  const problems = [];
  const groups = new Map();
  for (const line of body) {
    const raw = {};
    for (const [key, index] of Object.entries(columns))
      raw[key] = line.values[index];
    if (Object.values(raw).every(blank)) continue;
    const complain = (message) =>
      problems.push({
        row: line.number,
        message: `Row ${line.number}: ${message}`,
      });

    const code = normalizeStoneCode(raw.code);
    const codeError = code ? checkStoneCode(code) : "Add a Stone ID";
    if (codeError) {
      complain(codeError);
      continue;
    }
    if (!groups.has(code))
      groups.set(code, { row: line.number, details: {}, slabs: [] });
    const group = groups.get(code);

    for (const key of DETAIL_KEYS) {
      let value = text(raw[key]).slice(0, 80);
      if (key === "kind") value = kindId(value);
      if (key === "placement" && value) {
        const id = placementId(value);
        if (!id) {
          complain("Center or side must be Center or Side");
          continue;
        }
        value = id;
      }
      if (!value) continue;
      if (!group.details[key]) group.details[key] = value;
      else if (!same(group.details[key], value))
        complain(
          `${STONE_COLUMNS.find((c) => c.key === key).header} is "${value}" here but "${group.details[key]}" on an earlier row for ${code}`,
        );
    }
    group.slabs.push({
      row: line.number,
      from: toNumber(raw.from),
      to: toNumber(raw.to),
      price: toNumber(raw.price),
    });
  }

  const stones = [];
  for (const [code, group] of groups) {
    const before = problems.length;
    const complain = (message) =>
      problems.push({
        row: group.row,
        message: `Row ${group.row}: ${message}`,
      });
    const old = saved[code];
    // A detail column missing from the sheet keeps what is saved.
    const given = (name) =>
      group.details[name] ??
      (old && !(name in columns) ? String(old[name] ?? "") : "");
    const options = stoneOptions({
      kind: stoneKind(given("kind"))?.id ?? old?.kind,
      placement: given("placement") === "side" ? "side" : "main",
    });
    const { details, errors } = readStoneDetails(
      (name) =>
        options[name]?.find((item) => same(item, given(name))) ?? given(name),
      old,
      { keepSavedKind: true },
    );
    for (const message of Object.values(errors)) complain(message);
    const { slabs, error } = checkSlabs(
      group.slabs.map(({ from, to, price }) => ({ from, to, price })),
    );
    if (error) complain(error);
    const { weight, error: weightError } = readStoneWeight(given("weight"), {
      saved: old,
      slabs: error ? null : slabs,
      keepSaved: true,
    });
    if (weightError) complain(weightError);
    if (problems.length > before) continue;
    stones.push({
      code,
      title: group.details.title ?? old?.title ?? code,
      ...details,
      weight,
      slabs,
      isNew: !old,
    });
  }
  problems.sort((a, b) => a.row - b.row);
  return { stones, problems };
}

// Saves every stone together, so a failure leaves nothing half done.
export async function importStones({ shop, stones }) {
  await db.$transaction(
    stones.map((stone) => {
      const fields = { ...stone };
      delete fields.code;
      delete fields.isNew;
      return db.stone.upsert({
        where: { shop_code: { shop, code: stone.code } },
        create: { shop, code: stone.code, ...fields },
        update: fields,
      });
    }),
  );
  const added = stones.filter((stone) => stone.isNew).length;
  return { added, updated: stones.length - added };
}

// Checks a file and, when `commit` is set and it has no problems, saves it.
export async function importStoneSheet({
  shop,
  buffer,
  fileName,
  commit = false,
}) {
  const saved = Object.fromEntries(
    (await db.stone.findMany({ where: { shop } })).map((stone) => [
      stone.code,
      stone,
    ]),
  );
  const { stones, problems, error } = await readStoneSheet(buffer, {
    fileName,
    saved,
  });
  if (error) return { error };
  const preview = {
    add: stones.filter((stone) => stone.isNew).map((stone) => stone.code),
    update: stones.filter((stone) => !stone.isNew).map((stone) => stone.code),
    problems,
  };
  if (!commit || problems.length) return { preview };
  return { preview, ...(await importStones({ shop, stones })) };
}

const EXAMPLE = {
  code: "RD-G-VS1",
  title: "Round G VS1",
  kind: "natural-diamond",
  placement: "main",
  stoneCount: null,
  weight: 0.5,
  shape: "Round",
  color: "G",
  clarity: "VS1",
  cut: "Excellent",
  slabs: [
    { from: 0.01, to: 0.5, price: 60000 },
    { from: 0.5, to: 1, price: 90000 },
  ],
};

export async function stoneWorkbook(stones, { template = false } = {}) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Stones", {
    views: [{ state: "frozen", ySplit: 1, xSplit: 1 }],
  });
  sheet.columns = STONE_COLUMNS.map(({ key, header, width }) => ({
    key,
    header,
    width,
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.addRows(stoneRows(template ? [EXAMPLE] : stones));

  if (template) {
    const values = workbook.addWorksheet("Allowed values");
    const lists = [
      ["Stone type", STONE_KINDS.map((kind) => kind.label)],
      ["Center or side", ["Center", "Side"]],
      ["Shape", [...new Set([...STONE_SHAPES.main, ...STONE_SHAPES.side])]],
      ["Colour", [...STONE_COLORS, ...FANCY_COLORS]],
      ["Clarity", STONE_CLARITIES],
      ["Cut", CUT_GRADES],
    ];
    values.columns = lists.map(([header]) => ({ header, width: 20 }));
    values.getRow(1).font = { bold: true };
    const longest = Math.max(...lists.map(([, list]) => list.length));
    for (let index = 0; index < longest; index += 1)
      values.addRow(lists.map(([, list]) => list[index] ?? null));
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function stoneCsv(stones) {
  return toCsv(STONE_COLUMNS, stoneRows(stones));
}
