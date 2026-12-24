import { metalLabel, rateKey } from "./metals.js";
import { roundTo } from "./numbers.js";
import { setupGaps } from "./setup.js";

// Works out the price of one variant. Used by the server when updating Shopify
// and by the browser for the live preview, so both always agree.
//
// Returns { ok: true, price, compareAtPrice, parts, breakup } or
// { ok: false, problem } with a message a merchant can act on.
//
// `sizeCharge` is the ring size charge as the customer sees it, GST included.
// It is added after markup, with its GST counted in the tax line.
export function calculatePrice(
  setup,
  { rates, settings, stones, sizeCharge = 0 },
) {
  const gaps = setupGaps(setup);
  if (gaps.length) return fail(`Add the ${gaps.join(" and ")}`);

  const { defaults } = settings;
  const pick = (value, fallback) => value ?? fallback ?? 0;

  // Metal
  const metals = [
    { metal: setup.metal, purity: setup.purity, weight: setup.weight },
    ...setup.extraMetals,
  ];
  let metal = 0;
  for (const part of metals) {
    const key = rateKey(part.metal, part.purity);
    const rate = rates?.[key];
    if (!(rate > 0)) {
      return fail(
        part.metal === "gold"
          ? `There is no rate for ${part.purity}K gold. Turn it on in Settings, or set a rate.`
          : `There is no rate for ${metalLabel(part.metal).toLowerCase()}. Set one on the dashboard.`,
      );
    }
    part.rate = rate;
    part.amount = rate * part.weight;
    metal += part.amount;
  }
  const totalWeight = metals.reduce((sum, part) => sum + part.weight, 0);

  // Making and wastage
  const wastage = metal * percent(pick(setup.wastagePct, defaults.wastagePct));
  const makingRate = pick(setup.making, defaults.making);
  const makingFull =
    (settings.makingUnit === "percent"
      ? metal * percent(makingRate)
      : makingRate * totalWeight) + pick(setup.makingFixed);
  const makingDiscount = makingFull * percent(pick(setup.makingDiscountPct));

  // Stones: typed prices plus anything priced from the stone list
  const stoneTotals = {
    diamond: pick(setup.diamondPrice),
    moissanite: pick(setup.moissanitePrice),
    gemstone: pick(setup.gemstonePrice),
  };
  const carats = { diamond: 0, moissanite: 0, gemstone: 0 };
  for (const row of setup.stones) {
    const stone = stones?.[row.code];
    if (!stone) return fail(`The stone "${row.code}" no longer exists`);
    // Without a carat weight the stone is listed but not priced
    if (!row.weight) continue;
    const slab = findSlab(stone.slabs, row.weight);
    if (!slab)
      return fail(
        `${row.code} has no price for a ${row.weight} ct stone. Add a weight range for it.`,
      );
    stoneTotals[stone.type] += row.weight * row.count * slab.price;
    carats[stone.type] += row.weight * row.count;
  }
  const diamondDiscount =
    stoneTotals.diamond * percent(pick(setup.diamondDiscountPct));
  const stonesFull =
    stoneTotals.diamond + stoneTotals.moissanite + stoneTotals.gemstone;

  const taxRate = settings.taxEnabled
    ? percent(pick(setup.taxPct, defaults.taxPct))
    : 0;
  const size = sizeCharge / (1 + taxRate);

  // The same steps run twice: once with discounts for the selling price, once
  // without for the compare-at price.
  const total = (making, stoneValue) => {
    const subtotal = metal + wastage + making + stoneValue;
    const shipping =
      settings.shippingUnit === "percent"
        ? subtotal * percent(pick(setup.shipping))
        : pick(setup.shipping);
    const misc = pick(setup.misc);
    const base = {
      everything: subtotal + shipping + misc,
      metal,
      metal_making: metal + wastage + making,
    }[settings.markupBase];
    const markup = base * percent(pick(setup.markupPct, defaults.markupPct));
    const beforeTax = subtotal + shipping + misc + markup + size;
    return {
      shipping,
      misc,
      markup,
      tax: beforeTax * taxRate,
      total: beforeTax * (1 + taxRate),
    };
  };

  const selling = total(
    makingFull - makingDiscount,
    stonesFull - diamondDiscount,
  );
  const calculated = roundTo(selling.total, settings.priceStep);
  let price = calculated;
  const bottom = settings.bottomPriceEnabled ? pick(setup.bottomPrice) : 0;
  const atBottom = bottom > price;
  if (atBottom) price = roundTo(bottom, settings.priceStep);

  if (!(price > 0) || !Number.isFinite(price))
    return fail("The price came out as zero. Check the numbers.");

  let compareAtPrice = null;
  if (settings.manageCompareAt) {
    const before =
      makingDiscount + diamondDiscount > 0
        ? total(makingFull, stonesFull).total
        : price * (1 + percent(pick(setup.compareAtPct)));
    const rounded = roundTo(before, settings.priceStep);
    if (rounded > price) compareAtPrice = rounded;
  }

  const parts = {
    metals,
    metal,
    wastage,
    making: makingFull,
    makingDiscount,
    stones: stoneTotals,
    carats,
    diamondDiscount,
    size,
    ...selling,
    taxPct: taxRate * 100,
    atBottom,
  };
  return {
    ok: true,
    price,
    compareAtPrice,
    parts,
    breakup: buildBreakup(price, parts, settings),
  };
}

const percent = (value) => value / 100;
const fail = (problem) => ({ ok: false, problem });

// A stone exactly on a boundary belongs to the lower range.
export function findSlab(slabs, weight) {
  return [...slabs]
    .sort((a, b) => a.from - b.from)
    .find((slab) => weight >= slab.from && weight <= slab.to);
}

// What shoppers see. The rows always add up to the price exactly: rounding and
// any lowest-price top-up go into the making charges row.
export function buildBreakup(price, parts, settings) {
  const step = Math.min(settings.priceStep, 1);
  const rows = [];
  const add = (key, label, amount, detail) => {
    const value = roundTo(amount, step);
    if (value !== 0)
      rows.push({ key, label, amount: value, ...(detail ? { detail } : {}) });
  };

  for (const part of parts.metals) {
    const name =
      part.metal === "gold" ? `${part.purity}K Gold` : metalLabel(part.metal);
    add("metal", name, part.amount, {
      weight: part.weight,
      ...(settings.breakup.showRate ? { rate: part.rate } : {}),
    });
  }
  for (const [type, label] of [
    ["diamond", "Diamonds"],
    ["moissanite", "Moissanite"],
    ["gemstone", "Gemstones"],
  ]) {
    const carats = roundTo(parts.carats[type], 0.001);
    add(type, label, parts.stones[type], carats > 0 ? { carats } : null);
  }
  add("diamond_discount", "Diamond discount", -parts.diamondDiscount);
  add("making_discount", "Making discount", -parts.makingDiscount);
  if (settings.breakup.showMarkup)
    add("other", "Other charges", parts.shipping + parts.misc + parts.markup);
  add("size", "Size charge", parts.size ?? 0);

  const tax = roundTo(parts.tax, step);
  const listed = rows.reduce((sum, row) => sum + row.amount, 0);
  const making = roundTo(price - tax - listed, step);

  if (Math.abs(making) > 2 * step || parts.making > 0) {
    const index = rows.findIndex((row) => row.key === "making_discount");
    const row = {
      key: "making",
      label: settings.breakup.makingLabel,
      amount: making,
    };
    if (index === -1) rows.push(row);
    else rows.splice(index, 0, row);
  } else if (making !== 0) {
    rows[0].amount = roundTo(rows[0].amount + making, step);
  }
  if (tax !== 0)
    rows.push({
      key: "tax",
      label: `${settings.breakup.taxLabel} (${roundTo(parts.taxPct, 0.01)}%)`,
      amount: tax,
    });

  return { price, rows };
}
