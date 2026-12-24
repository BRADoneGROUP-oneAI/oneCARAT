import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkSlabs,
  checkStoneCode,
  normalizeStoneCode,
  readStoneDetails,
  slabsFromForm,
} from "../app/lib/stones.js";
import { readStoneSheet } from "../app/services/stoneSheet.server.js";
import { productStoneSummary } from "../app/lib/stoneAssign.js";

const get = (o) => (n) => o[n] ?? "";

test("stone codes are normalised then checked", () => {
  assert.equal(
    checkStoneCode("RD VVS"),
    "Use letters, numbers and dashes, up to 40",
  );
  const code = normalizeStoneCode(" RD VVS ");
  assert.equal(code, "RD-VVS");
  assert.equal(checkStoneCode(code), null);
});

test("slabs are sorted by from", () => {
  const { slabs } = checkSlabs([
    { from: 0.2, to: 0.5, price: 2 },
    { from: 0.01, to: 0.2, price: 1 },
  ]);
  assert.equal(slabs[0].from, 0.01);
});

test("overlapping and empty slabs are rejected", () => {
  assert.equal(
    checkSlabs([
      { from: 0, to: 0.3, price: 1 },
      { from: 0.2, to: 0.5, price: 1 },
    ]).error,
    "The ranges starting at 0 and 0.2 overlap.",
  );
  assert.equal(
    checkSlabs([]).error,
    "Add at least one weight range with a price.",
  );
});

test("slabsFromForm reads slab.N.field entries", () => {
  const form = new FormData();
  form.set("slab.0.from", "0");
  form.set("slab.0.to", "0.5");
  form.set("slab.0.price", "100");
  assert.deepEqual(slabsFromForm(form), [{ from: 0, to: 0.5, price: 100 }]);
});

test("stone details are read and checked", () => {
  const ok = readStoneDetails(
    get({
      kind: "natural-diamond",
      shape: "Round",
      color: "G",
      clarity: "VS1",
      cut: "Ideal",
    }),
    null,
  );
  assert.equal(ok.details.type, "diamond");
  assert.deepEqual(ok.errors, {});
  assert.equal(
    readStoneDetails(get({ kind: "", shape: "Round" }), null).errors.kind,
    "Choose the stone type",
  );
});

test("keepSavedKind keeps the type of a stone saved without a kind", () => {
  const saved = { kind: "", type: "gemstone", clarity: "Eye clean" };
  const { details, errors } = readStoneDetails(
    get({ kind: "", clarity: "Eye clean" }),
    saved,
    { keepSavedKind: true },
  );
  assert.deepEqual(errors, {});
  assert.equal(details.type, "gemstone");
  assert.equal(details.kind, "");
  assert.equal(details.clarity, "Eye clean");
});

test("keepSavedKind keeps the saved kind when the type is left blank", () => {
  const saved = { kind: "natural-diamond", type: "diamond" };
  const { details, errors } = readStoneDetails(get({ kind: "" }), saved, {
    keepSavedKind: true,
  });
  assert.deepEqual(errors, {});
  assert.equal(details.kind, "natural-diamond");
  assert.equal(details.type, "diamond");
});

test("a product's stones are summarised across its variants", () => {
  const dia = { stones: [{ code: "DIA-1", weight: 0.5, count: 1 }] };
  assert.equal(
    productStoneSummary(2, [dia, dia]).text,
    "DIA-1 \u00b7 0.5 ct \u00d71 on all 2 variants",
  );
  assert.equal(productStoneSummary(3, [dia, dia]).text, "Mixed");
  assert.equal(productStoneSummary(2, []).text, "No stones");
});

const HEAD =
  "Stone ID,Name,Stone type,Main or side,Number of stones,Shape,Colour,Clarity,Cut,From ct,To ct,Price per ct,Carat weight (each)";
const sheet = (...lines) =>
  readStoneSheet(Buffer.from([HEAD, ...lines].join("\n")), {
    fileName: "x.csv",
    saved: {},
  });

test("a stone sheet groups rows by stone ID into ranges", async () => {
  const { stones, problems } = await sheet(
    "DIA-1,,natural diamond,main,,Round,G,VS1,Excellent,0.01,0.2,100,0.1",
    "DIA-1,,Natural diamond,Main stone,,,,,,0.2,0.5,200",
    "SIDE-1,,Lab-grown-diamond,Side,24,Round,,,,0.001,0.01,50,0.005",
  );
  assert.deepEqual(problems, []);
  assert.equal(stones.length, 2);
  assert.equal(stones[0].slabs.length, 2);
  assert.equal(stones[0].kind, "natural-diamond");
  assert.equal(stones[1].placement, "side");
  assert.equal(stones[1].stoneCount, 24);
  assert.equal(stones[0].isNew, true);
});

test("a stone whose rows disagree is reported against the later row", async () => {
  const { problems } = await sheet(
    "DIA-1,,Natural diamond,Main,,Round,G,VS1,Excellent,0.01,0.2,100,0.1",
    "DIA-1,,Natural diamond,Main,,Oval,,,,0.2,0.5,200",
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /^Row 3: /);
});

test("overlapping ranges and a missing stone type are problems", async () => {
  const overlap = await sheet(
    "A-1,,Natural diamond,Main,,,,,,0,0.3,1,0.1",
    "A-1,,,,,,,,,0.2,0.5,1",
  );
  assert.match(overlap.problems[0].message, /overlap/);
  const noKind = await sheet("B-1,,,Main,,,,,,0,0.3,1,0.1");
  assert.match(noKind.problems[0].message, /Choose the stone type/);
});

test("a blank type on a saved lab-grown stone still allows fancy colours", () => {
  const saved = { kind: "lab-grown-diamond", type: "diamond" };
  const { details, errors } = readStoneDetails(
    get({ kind: "", color: "Fancy Yellow" }),
    saved,
    { keepSavedKind: true },
  );
  assert.deepEqual(errors, {});
  assert.equal(details.color, "Fancy Yellow");
});

test("stones are named by title and ID in pickers", async () => {
  const { stoneLabel } = await import("../app/lib/stoneAssign.js");
  assert.equal(
    stoneLabel({ code: "RD-G-VS1", title: "Round G VS1" }),
    "Round G VS1 (RD-G-VS1)",
  );
  assert.equal(stoneLabel({ code: "RD-G-VS1", title: "RD-G-VS1" }), "RD-G-VS1");
  assert.equal(stoneLabel({ code: "RD-G-VS1", title: "" }), "RD-G-VS1");
});

test("a stone's carat weight is optional and must fit one of its ranges", async () => {
  const { readStoneWeight } = await import("../app/lib/stones.js");
  const slabs = [{ from: 0.1, to: 0.5, price: 1 }];
  assert.deepEqual(readStoneWeight("0.3", { slabs }), { weight: 0.3 });
  assert.deepEqual(readStoneWeight("", { slabs }), { weight: null });
  assert.match(readStoneWeight("0.9", { slabs }).error, /covers 0.9 ct/);
  assert.equal(
    readStoneWeight("0", { slabs }).error,
    "Enter a carat weight above 0",
  );
  // An older stone without a weight can leave it blank in the sheet
  assert.deepEqual(
    readStoneWeight("", { saved: { weight: null }, slabs, keepSaved: true }),
    { weight: null },
  );
});

test("product sheet stones may leave out the weight and count", async () => {
  const { readRow } = await import("../app/lib/spreadsheet.js");
  const stones = {
    "RD-1": { code: "RD-1", weight: 0.5, placement: "main" },
  };
  const row = readRow(
    { variantId: "11", metal: "Silver", weight: "2", stones: "RD-1, RD-1//3" },
    { stones },
  );
  assert.deepEqual(row.setup.stones, [
    { code: "RD-1", weight: 0.5, count: 1 },
    { code: "RD-1", weight: 0.5, count: 3 },
  ]);
});

test("center stones are read from new and older sheets", async () => {
  const { STONE_PLACEMENTS } = await import("../app/lib/metals.js");
  assert.equal(STONE_PLACEMENTS[0].label, "Center stone");
  const read = (head, value) =>
    readStoneSheet(
      Buffer.from(
        `Stone ID,Stone type,${head},From ct,To ct,Price per ct\nC-1,Natural diamond,${value},0,1,5`,
      ),
      { fileName: "x.csv", saved: {} },
    );
  for (const [head, value] of [
    ["Center or side", "Center"],
    ["Center or side", "center stone"],
    ["Main or side", "Main"],
    ["Main or side", "Main stone"],
  ]) {
    const { stones, problems } = await read(head, value);
    assert.deepEqual(problems, [], `${head} ${value}`);
    assert.equal(stones[0].placement, "main");
  }
  const side = await read("Center or side", "Side");
  assert.equal(side.stones[0].placement, "side");
});
