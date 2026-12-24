import { test } from "node:test";
import assert from "node:assert/strict";
import { supportLinks } from "../app/lib/support.js";

test("help links are left out until they are set", () => {
  const without = (links) => ({ ...links, email: undefined });
  assert.deepEqual(without(supportLinks({})), { email: undefined });
  assert.deepEqual(without(supportLinks({ whatsapp: "", call: "  " })), {
    email: undefined,
  });
  assert.deepEqual(without(supportLinks({ whatsapp: "123", call: "abc" })), {
    email: undefined,
  });
});

test("setup calls are emailed to connect@bradonegroup.com", () => {
  assert.ok(
    supportLinks({}).email.startsWith("mailto:connect@bradonegroup.com?"),
  );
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

test("the setup call card emails us with the store filled in", () => {
  const { email } = supportLinks(
    { email: "help@example.com" },
    "demo.myshopify.com",
  );
  assert.ok(email.startsWith("mailto:help@example.com?subject="));
  const text = decodeURIComponent(email);
  assert.match(text, /subject=Book a setup call/);
  assert.match(text, /Store: demo\.myshopify\.com/);
  assert.equal(supportLinks({ email: "not an address" }).email, undefined);
  assert.equal(supportLinks({ email: "" }).email, undefined);
});
