import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PLANS,
  nextPlan,
  planForHandle,
  planPoints,
} from "../app/lib/plans.js";

// The handles and names below are the ones published in Shopify App Pricing.
// Shopify does not allow them to change, so the app must match them exactly.
test("each Shopify plan handle maps to its plan", () => {
  assert.equal(planForHandle("basic"), PLANS.basic);
  assert.equal(planForHandle("standard"), PLANS.standard);
  assert.equal(planForHandle("growth"), PLANS.growth);
  assert.equal(planForHandle("GROWTH"), PLANS.growth);
});

test("plan limits, names and prices match the published plans", () => {
  const summary = Object.values(PLANS).map((plan) => [
    plan.id,
    plan.label,
    plan.variants,
    plan.monthly,
    plan.yearly,
  ]);
  assert.deepEqual(summary, [
    ["basic", "Basic", 25000, 21, 227],
    ["standard", "Standard", 50000, 35, 378],
    ["growth", "Growth", 100000, 70, 756],
  ]);
});

test("unknown handles are no plan, so the store is sent to choose one", () => {
  for (const handle of [
    "shopify-test",
    "scale",
    "starter",
    "",
    null,
    "toString",
  ])
    assert.equal(planForHandle(handle), null, String(handle));
});

test("each plan lists 8 short points: limit, shared features, support", () => {
  for (const plan of Object.values(PLANS)) {
    const points = planPoints(plan);
    assert.equal(points.length, 8, plan.id);
    assert.equal(
      points[0],
      `Up to ${plan.variants.toLocaleString("en-US")} variants`,
    );
    assert.equal(points.at(-1), plan.support);
    for (const point of points) assert.ok(point.length <= 40, point);
  }
  assert.equal(planPoints(PLANS.basic)[0], "Up to 25,000 variants");
  assert.equal(planPoints(PLANS.growth)[7], "Priority support");
});

test("the upgrade goes to the next bigger plan, and none from the top", () => {
  assert.equal(nextPlan(PLANS.basic), PLANS.standard);
  assert.equal(nextPlan(PLANS.standard), PLANS.growth);
  assert.equal(nextPlan(PLANS.growth), null);
});
