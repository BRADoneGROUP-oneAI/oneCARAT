import { test } from "node:test";
import assert from "node:assert/strict";
import { calculatePrice, findSlab } from "../app/lib/pricing.js";
import { normalizeSettings } from "../app/lib/settings.js";
import { parseSetup } from "../app/lib/setup.js";

const rates = {
  gold24: 12800,
  gold18: 9600,
  gold14: 7500,
  gold9: 4791,
  silver: 165,
};
const settings = (changes = {}) => normalizeSettings(changes, "INR");
const setup = (raw) => {
  const { setup, errors } = parseSetup(raw);
  assert.deepEqual(errors, {});
  return setup;
};
const price = (raw, changes, stones = {}) =>
  calculatePrice(setup(raw), { rates, settings: settings(changes), stones });
const sum = (breakup) =>
  breakup.rows.reduce((total, row) => total + row.amount, 0);

// Real prices from the two live stores on 16 Dec 2026.
test("matches Dishi's 14K chain", () => {
  const result = price({
    metal: "Gold",
    purity: "14K",
    weight: 2.75,
    makingFixed: 25485,
  });
  assert.equal(result.price, 47493);
});

test("matches Dishi's 18K chain", () => {
  const result = price({
    metal: "gold",
    purity: 18,
    weight: 5.23,
    makingFixed: 55536,
  });
  assert.equal(result.price, 108916);
});

test("matches Diahart's 9K ring", () => {
  const result = price({
    metal: "gold",
    purity: 9,
    weight: 4.38,
    making: 10000,
    diamondPrice: 33728,
  });
  assert.equal(result.price, 101468);
});

test("matches Dishi's earring with a diamond discount and compare-at price", () => {
  const result = price(
    {
      metal: "gold",
      purity: 14,
      weight: 1.73,
      makingFixed: 29279,
      diamondPrice: 10800,
      diamondDiscountPct: 10,
    },
    { manageCompareAt: true },
  );
  assert.equal(result.price, 53533);
  assert.equal(result.compareAtPrice, 54646);
});

test("compare-at price is left alone unless the store turns it on", () => {
  const result = price({
    metal: "gold",
    purity: 14,
    weight: 1,
    makingFixed: 1000,
    makingDiscountPct: 50,
  });
  assert.equal(result.compareAtPrice, null);
});

test("a making discount covers per-gram and fixed making charges", () => {
  const full = price({
    metal: "silver",
    weight: 10,
    making: 50,
    makingFixed: 500,
    taxPct: 0,
  });
  const half = price({
    metal: "silver",
    weight: 10,
    making: 50,
    makingFixed: 500,
    makingDiscountPct: 50,
    taxPct: 0,
  });
  assert.equal(full.price, 1650 + 500 + 500);
  assert.equal(half.price, 1650 + 500);
});

test("blank uses the store default, 0 means zero", () => {
  const defaults = { defaults: { taxPct: 3, making: 100, markupPct: 10 } };
  assert.equal(
    price({ metal: "silver", weight: 10 }, defaults).price,
    Math.round((1650 + 1000) * 1.1 * 1.03),
  );
  assert.equal(
    price(
      { metal: "silver", weight: 10, making: 0, markupPct: 0, taxPct: 0 },
      defaults,
    ).price,
    1650,
  );
});

test("shipping, other charges, markup and tax apply in that order", () => {
  const result = price(
    {
      metal: "silver",
      weight: 10,
      shipping: 10,
      misc: 35,
      markupPct: 20,
      taxPct: 5,
    },
    { priceStep: 0.01 },
  );
  assert.equal(result.price, 2331); // ((1650 + 165) + 35) x 1.2 x 1.05
});

test("markup can apply to the metal only", () => {
  const result = price(
    {
      metal: "silver",
      weight: 10,
      makingFixed: 1000,
      markupPct: 10,
      taxPct: 0,
    },
    { markupBase: "metal" },
  );
  assert.equal(result.price, 1650 + 1000 + 165);
});

test("making can be a percentage of the metal value", () => {
  const result = price(
    { metal: "silver", weight: 10, making: 20, taxPct: 0 },
    { makingUnit: "percent" },
  );
  assert.equal(result.price, 1650 * 1.2);
});

test("stones are priced by the range that fits each stone", () => {
  const stones = {
    "RD-VVS": {
      type: "diamond",
      slabs: [
        { from: 0.2, to: 0.5, price: 35000 },
        { from: 0.01, to: 0.2, price: 25000 },
      ],
    },
  };
  const raw = {
    metal: "gold",
    purity: 18,
    weight: 1,
    taxPct: 0,
    stones: [
      { code: "RD-VVS", weight: 0.25, count: 2 },
      { code: "RD-VVS", weight: 0.1, count: 10 },
    ],
  };
  assert.equal(price(raw, {}, stones).price, 9600 + 0.5 * 35000 + 1 * 25000);
  assert.equal(findSlab(stones["RD-VVS"].slabs, 0.2).price, 25000);
  const tooBig = price(
    { ...raw, stones: [{ code: "RD-VVS", weight: 2 }] },
    {},
    stones,
  );
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.problem, /no price for a 2 ct stone/);
});

test("two-tone pieces add each metal at its own rate", () => {
  const result = price({
    metal: "gold",
    purity: 18,
    weight: 2,
    taxPct: 0,
    extraMetals: [{ metal: "silver", weight: 3 }],
  });
  assert.equal(result.price, 19200 + 495);
});

test("the lowest selling price is used when it is higher", () => {
  const raw = { metal: "silver", weight: 1, bottomPrice: 999, taxPct: 3 };
  assert.equal(price(raw).price, 170);
  const result = price(raw, { bottomPriceEnabled: true });
  assert.equal(result.price, 999);
  assert.equal(sum(result.breakup), 999);
});

test("never returns a price when a rate or a detail is missing", () => {
  assert.match(
    price({ metal: "platinum", weight: 2 }).problem,
    /no rate for platinum/,
  );
  assert.match(
    price({ metal: "gold", purity: 10, weight: 2 }).problem,
    /no rate for 10K/,
  );
  assert.match(price({ metal: "gold", weight: 2 }).problem, /gold purity/);
  assert.match(price({ metal: "gold", purity: 18 }).problem, /metal weight/);
});

test("breakup rows always add up to the price", () => {
  const cases = [
    {
      metal: "gold",
      purity: 14,
      weight: 1.73,
      makingFixed: 29279,
      diamondPrice: 10800,
      diamondDiscountPct: 10,
    },
    {
      metal: "gold",
      purity: 9,
      weight: 4.38,
      making: 10000,
      diamondPrice: 33728,
      makingDiscountPct: 12.5,
    },
    { metal: "silver", weight: 3.333 },
    {
      metal: "gold",
      purity: 18,
      weight: 1.117,
      markupPct: 7,
      misc: 33.5,
      wastagePct: 4,
      shipping: 1.5,
    },
  ];
  for (const raw of cases)
    for (const priceStep of [0.01, 1, 10, 100])
      for (const showMarkup of [true, false]) {
        const result = price(raw, { priceStep, breakup: { showMarkup } });
        assert.ok(
          Math.abs(sum(result.breakup) - result.price) < 1e-6,
          JSON.stringify({ raw, priceStep, result }),
        );
      }
});

test("a stone without a carat weight is kept but adds nothing to the price", () => {
  const stones = {
    "RD-VVS": {
      type: "diamond",
      slabs: [{ from: 0.01, to: 0.5, price: 35000 }],
    },
  };
  const raw = {
    metal: "gold",
    purity: 18,
    weight: 1,
    taxPct: 0,
    stones: [{ code: "RD-VVS", weight: "", count: 3 }],
  };
  const { setup: parsed, errors } = parseSetup(raw, { stones });
  assert.deepEqual(errors, {});
  assert.deepEqual(parsed.stones, [{ code: "RD-VVS", weight: null, count: 3 }]);
  assert.equal(price(raw, {}, stones).price, 9600);
  // A weight that is given must still be above 0
  assert.match(
    parseSetup(
      { ...raw, stones: [{ code: "RD-VVS", weight: "0" }] },
      { stones },
    ).errors.stones,
    /above 0/,
  );
});

test("stone rows read without a weight when there is none", async () => {
  const { stoneRowText } = await import("../app/lib/stoneAssign.js");
  assert.equal(
    stoneRowText({ code: "RD-1", weight: 0.1, count: 2 }),
    "RD-1 · 0.1 ct ×2",
  );
  assert.equal(
    stoneRowText({ code: "RD-1", weight: null, count: 2 }),
    "RD-1 ×2",
  );
});
