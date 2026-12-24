import { data } from "react-router";
import { setupFromForm } from "../lib/setup";
import { startingVariant } from "../lib/sizing";
import { getProduct } from "../services/catalog.server";
import { appContext } from "../services/context.server";
import { getSizeRule } from "../services/sizeRules.server";
import {
  applyStonesToProduct,
  saveVariantStones,
} from "../services/stoneAssign.server";

const NOT_IN_PLAN = "Stone prices are not part of your plan.";

// One product's variants and their stones, for the Overview's stones table.
export const loader = async ({ request, params }) => {
  const { shop, gql, plan } = await appContext(request);
  if (!plan.stones) return { problem: NOT_IN_PLAN };
  const product = await getProduct({
    gql,
    shop: shop.shop,
    id: params.productId,
  });
  if (!product)
    return data({ problem: "That product was not found" }, { status: 404 });
  const rule = await getSizeRule(shop.shop, product.id);
  return {
    product: { id: params.productId, title: product.title },
    variants: product.variants.map((variant) => ({
      id: variant.id,
      title: variant.title,
      stones: variant.setup?.stones ?? [],
      // With "price every size from the starting size", only the starting
      // variant's stones count.
      editable:
        startingVariant(rule, variant, product.variants).id === variant.id,
    })),
  };
};

// Reads fields named like "variant.<variant id>.0.code". A variant listed in
// "variant" with no rows has had all its stones removed.
function variantChanges(form) {
  const changes = new Map(
    form.getAll("variant").map((id) => [String(id), new Map()]),
  );
  for (const [name, value] of form.entries()) {
    const match = /^variant\.(.+)\.(\d+)\.(code|weight|count)$/.exec(name);
    if (!match) continue;
    const [, variantId, index, field] = match;
    if (!changes.has(variantId)) changes.set(variantId, new Map());
    const rows = changes.get(variantId);
    if (!rows.has(index)) rows.set(index, {});
    rows.get(index)[field] = value;
  }
  return [...changes].map(([variantId, rows]) => ({
    variantId,
    rows: [...rows.values()],
  }));
}

export const action = async ({ request, params }) => {
  const { shop, gql, plan } = await appContext(request);
  if (!plan.stones) return { problem: NOT_IN_PLAN };
  const form = await request.formData();
  const intent = form.get("intent");
  const target = { shop: shop.shop, gql, productId: params.productId };
  let result;
  if (intent === "apply")
    result = await applyStonesToProduct({
      ...target,
      rows: setupFromForm(form).stones,
    });
  else if (intent === "variants")
    result = await saveVariantStones({
      ...target,
      changes: variantChanges(form),
    });
  else return data({ problem: "Unknown action" }, { status: 400 });
  return result.ok
    ? { ...result, toast: "Saved. The price is updating." }
    : result;
};
