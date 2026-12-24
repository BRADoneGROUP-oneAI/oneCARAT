import { test } from "node:test";
import assert from "node:assert/strict";
import { supportLinks } from "../app/lib/support.js";

test("help links are left out until they are set", () => {
  // The email link is always there, with our address
  const others = (links) => {
    const rest = { ...links };
    delete rest.email;
    delete rest.emailAddress;
    return rest;
  };
  assert.deepEqual(others(supportLinks({})), {});
  assert.deepEqual(others(supportLinks({ whatsapp: "", call: "  " })), {});
  assert.deepEqual(others(supportLinks({ whatsapp: "123", call: "abc" })), {});
});

test("setup calls are emailed to connect@bradonegroup.com", () => {
  assert.ok(supportLinks({}).emailAddress === "connect@bradonegroup.com");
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
  assert.ok(email.startsWith("https://mail.google.com/mail/?view=cm"));
  assert.match(decodeURIComponent(email), /to=help@example\.com/);
  const text = decodeURIComponent(email.replaceAll("+", " "));
  assert.match(text, /su=Book a setup call/);
  assert.match(text, /Store: demo\.myshopify\.com/);
  assert.equal(supportLinks({ email: "not an address" }).email, undefined);
  assert.equal(supportLinks({ email: "" }).email, undefined);
});
