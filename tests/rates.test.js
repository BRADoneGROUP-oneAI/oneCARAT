import { test } from "node:test";
import assert from "node:assert/strict";
import {
  automaticUpdateProblem,
  marketRate,
  parseTypedRates,
  resolveRates,
  withPurities,
} from "../app/lib/rates.js";
import { normalizeSettings } from "../app/lib/settings.js";
import {
  copySetup,
  guessMetal,
  parsePurity,
  parseSetup,
} from "../app/lib/setup.js";
import { roundTo, toNumber } from "../app/lib/numbers.js";
import { readRow } from "../app/lib/spreadsheet.js";

// Shaped like a real metals.dev response from 16 Dec 2026.
const snapshot = {
  base: "INR",
  ratesAt: "2026-12-16T16:55:13.489Z",
  metals: {
    gold: 10745.5233,
    silver: 123.6085,
    platinum: 3783.3459,
    palladium: 2591.4156,
    ibja_gold: 12490.0156,
    ibja_silver: 145.8984,
    mcx_gold: 12452.1999,
    mcx_silver: 147.7369,
  },
  currencies: { INR: 1, USD: 92.17138897 },
};
const now = new Date("2026-12-16T17:30:00Z").getTime();
const all = new Set(["gold", "silver", "platinum", "palladium"]);

test("Indian stores land close to the retail rates seen in both live stores", () => {
  const settings = normalizeSettings({}, "INR");
  const { rates, missing } = resolveRates({
    snapshot,
    settings,
    currency: "INR",
  });
  assert.deepEqual(missing, []);
  assert.equal(rates.gold24, 12777); // the live stores showed 12,775
  assert.equal(rates.silver, 165);
  assert.ok(Math.abs(rates.platinum - 5290) < 15);
  assert.equal(rates.gold18, Math.round(12777 * 0.75));
  assert.equal(rates.gold10, undefined); // not turned on
});

test("other currencies convert from the same response", () => {
  const settings = normalizeSettings({}, "USD");
  const { rates } = resolveRates({ snapshot, settings, currency: "USD" });
  assert.equal(rates.gold24, 116.58);
  assert.equal(marketRate(snapshot, "gold", "spot", "XYZ"), null);
});

test("a missing Indian rate is reported, never swapped for spot", () => {
  const broken = {
    ...snapshot,
    metals: { ...snapshot.metals, ibja_gold: undefined },
  };
  const settings = normalizeSettings({}, "INR");
  const resolved = resolveRates({
    snapshot: broken,
    settings,
    currency: "INR",
  });
  assert.deepEqual(resolved.missing, ["gold"]);
  assert.equal(resolved.rates.gold24, undefined);
  assert.equal(resolved.rates.gold18, undefined);
  assert.match(
    automaticUpdateProblem({
      snapshot: broken,
      resolved,
      previous: {},
      metalsInUse: all,
      settings,
      now,
    }).message,
    /No live rate came through for gold/,
  );
});

test("locked rates are never replaced by live ones", () => {
  const settings = normalizeSettings(
    { lockedRates: { gold24: 12800, gold14: 7500 } },
    "INR",
  );
  const { rates } = resolveRates({ snapshot, settings, currency: "INR" });
  assert.equal(rates.gold24, 12800);
  assert.equal(rates.gold14, 7500);
  assert.equal(rates.gold18, 9600);
  assert.equal(rates.silver, 165);
});

test("a floor holds the rate up", () => {
  const settings = normalizeSettings(
    { floorsEnabled: true, floors: { gold: 13000 } },
    "INR",
  );
  const { rates, floored } = resolveRates({
    snapshot,
    settings,
    currency: "INR",
  });
  assert.equal(rates.gold24, 13000);
  assert.deepEqual(floored, ["gold"]);
});

test("automatic updates stop on old rates and unusual moves", () => {
  const settings = normalizeSettings({}, "INR");
  const resolved = resolveRates({ snapshot, settings, currency: "INR" });
  const check = (previous, at = now, metalsInUse = all) =>
    automaticUpdateProblem({
      snapshot,
      resolved,
      previous,
      metalsInUse,
      settings,
      now: at,
    });
  assert.equal(check({ gold24: 12700, silver: 160 }), null);
  assert.equal(check({}), null);
  assert.match(check({ gold24: 11000 }).message, /moved up 16\.2%/);
  assert.equal(check({ gold24: 11000 }).review, true);
  assert.equal(check({ platinum: 1000 }, now, new Set(["gold"])), null);
  const old = check({ gold24: 12700 }, now + 30 * 3600 * 1000);
  assert.match(old.message, /24 hours old/);
  assert.equal(old.review, false);
});

test("typed rates are checked", () => {
  const settings = normalizeSettings({}, "INR");
  assert.deepEqual(
    Object.keys(parseTypedRates({ gold24: 0, silver: NaN }, settings).errors),
    ["gold24", "silver"],
  );
  assert.deepEqual(
    parseTypedRates({ gold24: 12800, gold18: 9600 }, settings).rates,
    { gold24: 12800, gold18: 9600 },
  );
  assert.equal(withPurities({ gold24: 1000 }, settings).gold18, 750);
});

test("setup checks catch bad input", () => {
  const { errors } = parseSetup({
    metal: "brass",
    weight: "abc",
    taxPct: "-3",
    markupPct: "5",
  });
  assert.deepEqual(Object.keys(errors).sort(), ["metal", "taxPct", "weight"]);
  assert.ok(parseSetup({ metal: "gold", purity: "13K" }).errors.purity);
  assert.match(
    parseSetup(
      { metal: "gold", purity: 18, stones: [{ code: "X", weight: 1 }] },
      { stoneCodes: new Set() },
    ).errors.stones,
    /no stone called/,
  );
});

test("reading numbers and purities", () => {
  assert.equal(toNumber("1,25,000.50"), 125000.5);
  assert.equal(toNumber(" "), null);
  assert.ok(Number.isNaN(toNumber("12g")));
  assert.equal(parsePurity("18 KT"), 18);
  assert.equal(parsePurity(""), null);
  assert.equal(roundTo(1.005, 0.01), 1.01);
  assert.equal(roundTo(54645.6, 1), 54646);
  assert.equal(roundTo(149.99, 100), 100);
});

test("guessing metal from a title", () => {
  assert.deepEqual(guessMetal("Aria Ring", "18K Yellow Gold / 12"), {
    metal: "gold",
    purity: 18,
  });
  assert.deepEqual(guessMetal("925 Sterling Silver Chain"), {
    metal: "silver",
    purity: null,
  });
  assert.deepEqual(guessMetal("Gold-tone gift box"), {
    metal: null,
    purity: null,
  });
});

test("copying details keeps each variant's own metal and purity", () => {
  const source = { metal: "gold", purity: 18, weight: 9.25, making: 900 };
  const copy = (target, keepMetal = true) =>
    copySetup(source, target, { keepMetal });

  // Not set up yet, so the name decides
  assert.deepEqual(copy({ setup: null, title: "14K Yellow Gold" }), {
    ...source,
    purity: 14,
  });
  // Saved details win over the name
  assert.equal(
    copy({ setup: { metal: "gold", purity: 22 }, title: "14K" }).purity,
    22,
  );
  assert.deepEqual(
    copy({ setup: null, title: "Size 12", productTitle: "Silver Band" }),
    { ...source, metal: "silver", purity: null },
  );
  // Nothing to go on, or asked to copy everything
  assert.equal(copy({ setup: null, title: "Size 12" }).purity, 18);
  assert.equal(copy({ setup: null, title: "14K" }, false).purity, 18);
});

test("sheet rows with only a guessed metal are not filled in yet", () => {
  const read = (row) =>
    readRow({ variantId: "11", ...row }, { stoneCodes: new Set() });
  assert.equal(read({ metal: "Gold", purity: "18K" }).blank, true);
  assert.equal(read({ metal: "Gold", purity: "18K", weight: 2 }).blank, false);

  // Charges without a weight are still a mistake worth showing
  const row = read({ metal: "Gold", purity: "18K", making: 900 });
  assert.equal(row.blank, false);
  assert.equal(row.errors.weight, "Add the metal weight");
});
