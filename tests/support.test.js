import { test } from "node:test";
import assert from "node:assert/strict";
import { supportLinks } from "../app/lib/support.js";

test("help links are left out until they are set", () => {
  assert.deepEqual(supportLinks({}), {});
  assert.deepEqual(supportLinks({ whatsapp: "", call: "  " }), {});
  assert.deepEqual(supportLinks({ whatsapp: "123", call: "abc" }), {});
});

test("WhatsApp opens a chat with the number and a setup message", () => {
  const { whatsapp } = supportLinks(
    { whatsapp: "+91 98765 43210" },
    "demo.myshopify.com",
  );
  assert.ok(whatsapp.startsWith("https://wa.me/919876543210?text="));
  assert.match(decodeURIComponent(whatsapp), /demo\.myshopify\.com/);
});

test("a setup call is a booking link or a phone number", () => {
  assert.equal(
    supportLinks({ call: "https://cal.com/onecarat/setup" }).call,
    "https://cal.com/onecarat/setup",
  );
  assert.equal(
    supportLinks({ call: "+91 98765 43210" }).call,
    "tel:+919876543210",
  );
  assert.equal(supportLinks({ call: "javascript:alert(1)" }).call, undefined);
});
