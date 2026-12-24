// Rules for a stone's ID, weight ranges and details. Shared by the stone page
// and the spreadsheet import so both accept exactly the same values.
import { STONE_PLACEMENTS, stoneKind, stoneOptions } from "./metals.js";
import { toNumber } from "./numbers.js";

const CODE_PATTERN = /^[\w.+-]{1,40}$/;

export function normalizeStoneCode(text) {
  return String(text ?? "")
    .trim()
    .replace(/\s+/g, "-");
}

// Returns an error message, or null when the ID is fine.
export function checkStoneCode(code) {
  return CODE_PATTERN.test(code)
    ? null
    : "Use letters, numbers and dashes, up to 40";
}

// Reads the slab.N.from / to / price fields of a submitted form.
export function slabsFromForm(form) {
  const rows = new Map();
  for (const [name, value] of form.entries()) {
    const match = /^slab\.(\d+)\.(from|to|price)$/.exec(name);
    if (!match) continue;
    if (!rows.has(match[1]))
      rows.set(match[1], { from: null, to: null, price: null });
    rows.get(match[1])[match[2]] = toNumber(value);
  }
  return [...rows.values()];
}

// Returns { slabs } or { error }. Weight ranges may touch but not overlap.
export function checkSlabs(rows) {
  const slabs = rows
    .filter((row) => Object.values(row).some((value) => value !== null))
    .sort((a, b) => a.from - b.from);

  if (!slabs.length)
    return { error: "Add at least one weight range with a price." };
  for (const [index, slab] of slabs.entries()) {
    const complete = Object.values(slab).every((value) => value !== null);
    if (!complete || !(slab.from >= 0 && slab.to > 0 && slab.price >= 0))
      return { error: "Fill in from, to and price for every range." };
    if (slab.to <= slab.from)
      return {
        error: `The range from ${slab.from} must end at a larger weight.`,
      };
    if (index && slab.from < slabs[index - 1].to)
      return {
        error: `The ranges starting at ${slabs[index - 1].from} and ${slab.from} overlap.`,
      };
  }
  return { slabs };
}

// Stone type, main or side, shape and grades. Each must be one of the
// choices offered, or the value already saved, so stones entered as free text
// before the dropdowns existed keep their details. With keepSavedKind, a
// saved stone that never had a type may leave it blank and keeps its type.
export function readStoneDetails(read, saved, { keepSavedKind = false } = {}) {
  const errors = {};
  const kind = stoneKind(read("kind"));
  const keepSaved = keepSavedKind && saved && !read("kind");
  if (!kind && !keepSaved) errors.kind = "Choose the stone type";
  const placement = STONE_PLACEMENTS.some(
    (item) => item.id === read("placement"),
  )
    ? read("placement")
    : "main";
  const options = stoneOptions({
    kind: kind?.id ?? (keepSaved ? saved.kind : undefined),
    placement,
  });
  const allowed = (field, value, list, label) => {
    if (!value || list.includes(value) || value === saved?.[field])
      return value;
    errors[field] = `Choose a ${label} from the list`;
    return "";
  };

  const details = {
    type: kind?.type ?? saved?.type ?? "diamond",
    kind: kind?.id ?? (keepSaved ? (saved.kind ?? "") : ""),
    placement,
    shape: allowed("shape", read("shape"), options.shape, "shape"),
    color: allowed("color", read("color"), options.color, "colour"),
    clarity: allowed("clarity", read("clarity"), options.clarity, "clarity"),
    cut: allowed("cut", read("cut"), options.cut, "cut grade"),
    stoneCount: null,
  };
  if (placement === "side") {
    const count = toNumber(read("stoneCount"));
    if (
      count !== null &&
      !(Number.isInteger(count) && count > 0 && count <= 10000)
    )
      errors.stoneCount = "Enter a whole number of stones, from 1 to 10,000";
    else details.stoneCount = count;
  }
  return { details, errors };
}

// The carat weight of one stone: { weight } or { error }. It must fall in
// one of the stone's weight ranges, or the stone could not be priced. With
// keepSaved, a blank weight keeps the saved stone's, which older stones may
// not have.
export function readStoneWeight(text, { saved, slabs, keepSaved = false }) {
  const weight = toNumber(text);
  if (weight === null) {
    if (keepSaved && saved) return { weight: saved.weight ?? null };
    return { error: "Enter the carat weight of one stone" };
  }
  if (!(weight > 0 && weight <= 1000))
    return { error: "Enter a carat weight above 0" };
  if (slabs && !slabs.some((slab) => weight >= slab.from && weight <= slab.to))
    return {
      error: `None of the weight ranges covers ${weight} ct. Add a range for it or change the weight.`,
    };
  return { weight };
}
