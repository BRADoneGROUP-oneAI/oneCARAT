import { test } from "node:test";
import assert from "node:assert/strict";
import { loader } from "../app/routes/_index/route.js";

const visit = async (url) => {
  try {
    await loader({ request: new Request(url) });
  } catch (response) {
    return response;
  }
  assert.fail("The front page should always redirect");
};

test("the front page always goes to the dashboard, never a login form", async () => {
  const bare = await visit("https://app.example/");
  assert.equal(bare.status, 302);
  assert.equal(bare.headers.get("Location"), "/app");

  const fromAdmin = await visit(
    "https://app.example/?shop=onecarat.myshopify.com&host=abc&embedded=1",
  );
  assert.equal(
    fromAdmin.headers.get("Location"),
    "/app?shop=onecarat.myshopify.com&host=abc&embedded=1",
  );
});
