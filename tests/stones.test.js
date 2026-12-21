import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STONE_KINDS,
  STONE_TYPES,
  stoneOptions,
  stoneSummary,
} from "../app/lib/metals.js";

// Values from the "Jewellery Metafields – Value Guide".
test("every stone type is priced as a diamond, moissanite or gemstone", () => {
  const priced = new Set(STONE_TYPES.map((type) => type.id));
  for (const kind of STONE_KINDS) assert.ok(priced.has(kind.type), kind.id);
  const typeOf = Object.fromEntries(STONE_KINDS.map((k) => [k.id, k.type]));
  assert.equal(typeOf["natural-diamond"], "diamond");
  assert.equal(typeOf["lab-grown-diamond"], "diamond");
  assert.equal(typeOf["cubic-zirconia"], "gemstone");
});

test("main stones offer the guide's shapes, colours, clarities and cuts", () => {
  const main = stoneOptions({ kind: "natural-diamond", placement: "main" });
  assert.deepEqual(main.shape, [
    "Round",
    "Oval",
    "Princess",
    "Emerald",
    "Cushion",
    "Pear",
    "Marquise",
    "Radiant",
    "Asscher",
    "Heart",
  ]);
  assert.deepEqual(main.color, ["D", "E", "F", "G", "H", "I", "J"]);
  assert.equal(main.clarity.at(0), "FL");
  assert.equal(main.clarity.at(-1), "I1");
  assert.deepEqual(main.cut, ["Ideal", "Excellent", "Very Good", "Good"]);
});

test("fancy colours are only offered for lab-grown diamonds", () => {
  const lab = stoneOptions({ kind: "lab-grown-diamond", placement: "main" });
  assert.ok(lab.color.includes("Fancy Pink"));
  const natural = stoneOptions({ kind: "natural-diamond", placement: "main" });
  assert.ok(!natural.color.includes("Fancy Pink"));
});

test("side stones have every main stone field, with side shapes", () => {
  const main = stoneOptions({ kind: "natural-diamond", placement: "main" });
  const side = stoneOptions({ kind: "natural-diamond", placement: "side" });
  assert.ok(side.shape.includes("Tapered Baguette"));
  assert.ok(side.shape.includes("Mixed"));
  assert.ok(!side.shape.includes("Heart"));
  assert.deepEqual(side.color, main.color);
  assert.deepEqual(side.clarity, main.clarity);
  assert.deepEqual(side.cut, main.cut);
});

test("the stone summary reads well for new and older stones", () => {
  assert.equal(
    stoneSummary({
      kind: "natural-diamond",
      type: "diamond",
      placement: "main",
      shape: "Round",
      color: "G",
      clarity: "VS1",
      cut: "Excellent",
    }),
    "Natural diamond · Round · G VS1 · Excellent",
  );
  assert.equal(
    stoneSummary({
      kind: "lab-grown-diamond",
      type: "diamond",
      placement: "side",
      stoneCount: 24,
      shape: "Tapered Baguette",
      color: "F",
      clarity: "VVS1",
      cut: "Excellent",
    }),
    "Lab-grown diamond · 24 side stones · Tapered Baguette · F VVS1 · Excellent",
  );
  assert.equal(
    stoneSummary({ kind: "moissanite", placement: "side", stoneCount: 1 }),
    "Moissanite · 1 side stone",
  );
  assert.equal(
    stoneSummary({ kind: "moissanite", placement: "side", stoneCount: null }),
    "Moissanite · Side stones",
  );
  // Saved before stone types existed: no kind, free-text details.
  assert.equal(
    stoneSummary({
      kind: "",
      type: "diamond",
      placement: "main",
      shape: "round",
      color: "EF",
      clarity: "VVS-VS",
      cut: "",
    }),
    "Diamond · round · EF VVS-VS",
  );
});
