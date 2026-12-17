import { test } from "node:test";
import assert from "node:assert/strict";
import { calculatePrice } from "../app/lib/pricing.js";
import { normalizeSettings } from "../app/lib/settings.js";
import { parseSetup } from "../app/lib/setup.js";
import { parseSizeRule, readSize, sizeChargeFor } from "../app/lib/sizing.js";

const rates = { gold24: 12800, gold14: 7500, gold9: 4791 };
const ring = parseSetup({
  metal: "gold",
  purity: 14,
  weight: 2.75,
  makingFixed: 25485,
}).setup;
const rule = (changes = {}) => ({
  option: "Ring size",
  start: 5,
  step: 400,
  smaller: "same",
  ...changes,
});
const size = (value) => [
  { name: "Metal", value: "14KT" },
  { name: "Ring size", value },
];
const charge = (value, changes) => sizeChargeFor(rule(changes), size(value));
const priceAt = (value, settingsChanges = {}, ruleChanges = {}) => {
  const { amount } = charge(value, ruleChanges);
  return calculatePrice(ring, {
    rates,
    settings: normalizeSettings(settingsChanges, "INR"),
    stones: {},
    sizeCharge: amount,
  });
};
const sum = (breakup) =>
  breakup.rows.reduce((total, row) => total + row.amount, 0);

test("the charge is (size - starting size) x amount per size", () => {
  assert.deepEqual(charge("5"), { amount: 0 });
  assert.deepEqual(charge("6"), { amount: 400 });
  assert.deepEqual(charge("18"), { amount: 5200 });
  assert.deepEqual(charge("6.5"), { amount: 600 });
});

test("smaller sizes keep the starting price unless told to go lower", () => {
  assert.deepEqual(charge("4"), { amount: 0 });
  assert.deepEqual(charge("4", { smaller: "lower" }), { amount: -400 });
});

test("a size that is not a number, or a missing option, is a problem", () => {
  assert.match(charge("Custom").problem, /Custom/);
  assert.match(
    sizeChargeFor(rule(), [{ name: "Metal", value: "14KT" }]).problem,
    /Ring size/,
  );
  assert.equal(sizeChargeFor(null, size("9")).amount, 0);
});

test("sizes are read from common ways of writing them", () => {
  assert.equal(readSize("7"), 7);
  assert.equal(readSize(" 7.5 "), 7.5);
  assert.equal(readSize("Size 7"), 7);
  assert.equal(readSize("7 US"), 7);
  assert.ok(Number.isNaN(readSize("7/8")));
  assert.ok(Number.isNaN(readSize("Custom")));
  assert.ok(Number.isNaN(readSize("")));
});

test("each size step adds exactly the amount to the shop price", () => {
  const base = priceAt("5").price;
  assert.equal(base, 47493); // same as with no rule
  assert.equal(priceAt("6").price - base, 400);
  assert.equal(priceAt("18").price - base, 5200);
  // Tax off: the charge is added in full
  const untaxed = priceAt("5", { taxEnabled: false }).price;
  assert.equal(priceAt("6", { taxEnabled: false }).price - untaxed, 400);
  // Markup never applies to the size charge
  const marked = priceAt("5", { defaults: { markupPct: 10 } }).price;
  assert.equal(priceAt("6", { defaults: { markupPct: 10 } }).price - marked, 400);
});

test("the breakup shows the size charge and still adds up", () => {
  for (const value of ["5", "6", "12.5", "18"]) {
    const { breakup, price } = priceAt(value);
    assert.equal(Math.round(sum(breakup)), price);
  }
  const rows = priceAt("9").breakup.rows;
  const row = rows.find((item) => item.key === "size");
  assert.equal(row.label, "Size charge");
  assert.equal(row.amount, Math.round(1600 / 1.03));
});

test("a lower price that reaches zero is never published", () => {
  const result = priceAt("1", {}, { smaller: "lower", step: 20000 });
  assert.equal(result.ok, false);
});

test("size rules are checked when saved", () => {
  assert.deepEqual(parseSizeRule({ option: "Ring size", start: "", step: "" }), {
    rule: null,
    errors: {},
  });
  assert.deepEqual(
    parseSizeRule({
      option: "Ring size",
      start: "5",
      step: "400",
      smaller: "lower",
    }),
    {
      rule: {
        option: "Ring size",
        start: 5,
        step: 400,
        smaller: "lower",
        fromStart: false,
      },
      errors: {},
    },
  );
  const bad = parseSizeRule({ option: "", start: "x", step: "-1" });
  assert.ok(bad.errors.option && bad.errors.start && bad.errors.step);
  assert.equal(
    parseSizeRule({ option: "Size", start: "5", step: "400", smaller: "?" })
      .rule.smaller,
    "same",
  );
});

test("every size can be priced from the starting size's details", async () => {
  const { startingVariant } = await import("../app/lib/sizing.js");
  const variant = (id, metal, colour, ringSize) => ({
    id,
    selectedOptions: [
      { name: "Metal", value: metal },
      { name: "Colour", value: colour },
      { name: "Ring size", value: ringSize },
    ],
  });
  const variants = [
    variant("y5", "9KT", "Yellow", "5"),
    variant("y7", "9KT", "Yellow", "7"),
    variant("r5", "9KT", "Rose", "5"),
    variant("r7", "9KT", "Rose", "7"),
    variant("w7", "9KT", "White", "7"),
  ];
  const on = rule({ fromStart: true });
  const pick = (id, ruleUsed = on) =>
    startingVariant(
      ruleUsed,
      variants.find((item) => item.id === id),
      variants,
    );
  assert.deepEqual(pick("y7"), { id: "y5" });
  assert.deepEqual(pick("r7"), { id: "r5" }); // same metal and colour only
  assert.deepEqual(pick("y5"), { id: "y5" });
  assert.match(pick("w7").problem, /size 5/);
  assert.deepEqual(pick("y7", rule()), { id: "y7" }); // setting off
  assert.deepEqual(startingVariant(null, variants[1], variants), { id: "y7" });
});

test("the setting is saved with the rule", () => {
  const read = (fromStart) =>
    parseSizeRule({ option: "Ring size", start: "5", step: "400", fromStart })
      .rule.fromStart;
  assert.equal(read("on"), true);
  assert.equal(read(true), true);
  assert.equal(read(undefined), false);
  assert.equal(read(""), false);
});
