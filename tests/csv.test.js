import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, toCsv } from "../app/lib/csv.js";

test("CSV text is read with quotes, commas and line breaks inside values", () => {
  const text =
    'Variant ID,Stones,Notes\r\n1,"RD-VVS/0.25/2, PR/0.1/1","say ""hi""\nthen bye"\n2,,\n';
  assert.deepEqual(parseCsv(text), [
    ["Variant ID", "Stones", "Notes"],
    ["1", "RD-VVS/0.25/2, PR/0.1/1", 'say "hi"\nthen bye'],
    ["2", "", ""],
  ]);
  assert.deepEqual(parseCsv("\uFEFFa;b\n1;2\n"), [["a;b"], ["1;2"]]);
  assert.deepEqual(parseCsv(""), []);
});

test("CSV text written by the app reads back the same", () => {
  const columns = [
    { key: "id", header: "Variant ID" },
    { key: "title", header: "Product" },
    { key: "weight", header: "Metal weight (g)" },
  ];
  const rows = [
    { id: "11", title: 'Aria "Halo", 18K', weight: 2.75 },
    { id: "12", title: "=HYPERLINK(1)", weight: null },
  ];
  const text = toCsv(columns, rows);
  assert.ok(text.startsWith("\uFEFF"), "starts with a BOM so Excel reads ₹");
  assert.deepEqual(parseCsv(text), [
    ["Variant ID", "Product", "Metal weight (g)"],
    ["11", 'Aria "Halo", 18K', "2.75"],
    // Text that a spreadsheet would run as a formula is made harmless
    ["12", "'=HYPERLINK(1)", ""],
  ]);
});
