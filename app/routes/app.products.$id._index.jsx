import { useState } from "react";
import { data, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  Fields,
  NumberInput,
  RunningJob,
  SaveForm,
  Select,
  on,
  usePolling,
  useToast,
} from "../components/ui";
import { ProductLinks } from "../components/product-links";
import { metalLabel } from "../lib/metals";
import { formatMoney, formatCount } from "../lib/numbers";
import { calculatePrice } from "../lib/pricing";
import { copySetup } from "../lib/setup";
import {
  SMALLER,
  parseSizeRule,
  sizeChargeFor,
  startingVariant,
} from "../lib/sizing";
import { getProduct, idNumber, variantGid } from "../services/catalog.server";
import { appContext } from "../services/context.server";
import { enqueueJob } from "../services/jobs.server";
import { activeJob } from "../services/jobView.server";
import { displayRates } from "../services/rates.server";
import {
  countReady,
  removeSetups,
  saveSetups,
  stonesByCode,
} from "../services/setups.server";
import { getSizeRule, saveSizeRule } from "../services/sizeRules.server";

async function load(request, params) {
  const context = await appContext(request);
  const product = await getProduct({
    gql: context.gql,
    shop: context.shop.shop,
    id: params.id,
  });
  if (!product)
    throw data("This product no longer exists in Shopify", { status: 404 });
  return { ...context, product };
}

export const loader = async ({ request, params }) => {
  const { shop, plan, product } = await load(request, params);
  const stones = await stonesByCode(shop.shop);
  const { rates, live } = await displayRates(shop, plan);
  const sizeRule = await getSizeRule(shop.shop, product.id);

  return {
    id: params.id,
    title: product.title,
    previewUrl: product.previewUrl,
    currency: shop.currency,
    hasRates: !live,
    job: await activeJob(shop, ["update", "undo"]),
    options: product.options,
    sizeRule,
    variants: product.variants.map(
      ({ id, setup, selectedOptions, ...variant }) => {
        const size = sizeChargeFor(sizeRule, selectedOptions);
        // With "price every size from the starting size", use its details
        const from = startingVariant(
          sizeRule,
          { id, selectedOptions },
          product.variants.filter((item) => item.ready),
        );
        const priced = product.variants.find((item) => item.id === from.id);
        const sizeValue = sizeRule
          ? (selectedOptions.find(
              (option) =>
                option.name.toLowerCase() === sizeRule.option.toLowerCase(),
            )?.value ?? null)
          : null;
        let result = null;
        if (variant.ready && rates.gold24 > 0)
          result =
            (size.problem ?? from.problem)
              ? { ok: false, problem: size.problem ?? from.problem }
              : calculatePrice(priced.setup, {
                  rates,
                  settings: shop.settings,
                  stones,
                  sizeCharge: size.amount,
                });
        const purity = setup?.purity ? `${setup.purity}K ` : "";
        return {
          ...variant,
          id: idNumber(id),
          metal: setup?.metal ? purity + metalLabel(setup.metal) : null,
          weight: setup?.weight ?? null,
          size: sizeValue,
          sizeCharge: size.amount ?? null,
          newPrice: result?.ok ? result.price : null,
          problem: result && !result.ok ? result.problem : null,
        };
      },
    ),
  };
};

export const action = async ({ request, params }) => {
  const { shop, plan, product } = await load(request, params);
  const form = await request.formData();
  const intent = form.get("intent");
  const summary = {
    id: product.id,
    title: product.title,
    variants: product.variants.length,
  };

  if (intent === "size") {
    const { rule, errors } = parseSizeRule({
      option: form.get("option"),
      start: form.get("start"),
      step: form.get("step"),
      smaller: form.get("smaller"),
      fromStart: form.get("fromStart"),
    });
    if (Object.keys(errors).length)
      return { errors, problem: Object.values(errors)[0] };
    if (rule && !product.options.includes(rule.option))
      return { problem: `This product has no "${rule.option}" option.` };
    await saveSizeRule({ shop: shop.shop, productId: product.id, rule });
    return {
      ok: true,
      toast: rule
        ? "Size pricing saved. Update this product to apply it."
        : "Size pricing removed. Update this product to apply it.",
    };
  }

  if (intent === "update") {
    await enqueueJob({
      shop: shop.shop,
      type: "update",
      params: { productIds: [product.id] },
    });
    return { toast: "Update started" };
  }

  const chosen = new Set(
    String(form.get("selected") ?? "")
      .split(",")
      .filter(Boolean)
      .map(variantGid),
  );
  const targets = product.variants.filter((variant) => chosen.has(variant.id));
  if (!targets.length) return { problem: "Choose at least one variant." };

  if (intent === "clear") {
    await removeSetups({
      shop: shop.shop,
      product: summary,
      variantIds: targets.map((variant) => variant.id),
    });
    return { toast: "Details cleared. Prices stay as they are." };
  }

  if (intent === "copy") {
    const source = product.variants.find(
      (variant) => variant.id === variantGid(form.get("source")),
    );
    if (!source?.ready)
      return { problem: "Choose a variant that is set up to copy from." };
    const added = targets.filter((variant) => !variant.ready).length;
    if ((await countReady(shop.shop)) + added > plan.variants)
      return {
        problem: `The ${plan.label} plan covers ${formatCount(plan.variants)} variants.`,
      };

    const keepMetal = form.get("keepMetal") === "true";
    const items = targets
      .filter((variant) => variant.id !== source.id)
      .map((variant) => ({
        variantId: variant.id,
        variantTitle: variant.title,
        sku: variant.sku,
        setup: copySetup(
          source.setup,
          { ...variant, productTitle: product.title },
          { keepMetal },
        ),
      }));
    await saveSetups({ shop: shop.shop, product: summary, items });
    return { toast: "Copied. Update this product when you are ready." };
  }

  return { problem: "Unknown action" };
};

export default function Product() {
  const {
    id,
    title,
    currency,
    variants,
    hasRates,
    job,
    options,
    sizeRule,
    previewUrl,
  } = useLoaderData();
  const fetcher = useFetcher();
  const [selected, setSelected] = useState([]);
  const [source, setSource] = useState("");
  const [keepMetal, setKeepMetal] = useState(true);
  useToast(fetcher);
  usePolling(Boolean(job));

  const ready = variants.filter((variant) => variant.ready);
  const changed = variants.filter(
    (variant) =>
      variant.newPrice !== null && variant.newPrice !== variant.price,
  );
  const busy = on(fetcher.state !== "idle");
  const everything = selected.length === variants.length;
  const copyFrom = source || ready[0]?.id || "";

  const toggle = (variantId) =>
    setSelected((list) =>
      list.includes(variantId)
        ? list.filter((item) => item !== variantId)
        : [...list, variantId],
    );
  const toggleAll = () =>
    setSelected(everything ? [] : variants.map((variant) => variant.id));
  const send = (intent, extra = {}) =>
    fetcher.submit(
      { intent, selected: selected.join(","), ...extra },
      { method: "post" },
    );

  // "Customer pays" is the full price after updating: GST and size charge in
  let updateNote = `"Customer pays" is the full price after you update, GST included. ${
    hasRates ? "It uses your saved rates." : "It uses today's live rates."
  }`;
  if (changed.length)
    updateNote += ` ${changed.length} of ${variants.length} prices will change.`;
  else updateNote += " Every price is already up to date.";

  return (
    <s-page heading={title}>
      <s-link slot="breadcrumb-actions" href="/app/products">
        Products
      </s-link>
      <ProductLinks productId={id} previewUrl={previewUrl} />
      {fetcher.data?.problem ? (
        <s-banner tone="critical" heading="That didn't work">
          {fetcher.data.problem}
        </s-banner>
      ) : null}
      <RunningJob job={job} />
      {ready.length < variants.length ? (
        <s-banner
          tone="warning"
          data-brand="setup-gap"
          heading={`${variants.length - ready.length} of ${variants.length} variants not set up`}
        >
          Their prices will not follow the metal rate.
        </s-banner>
      ) : null}

      <s-section padding="none" accessibilityLabel="Variants">
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="inline">
              <s-checkbox
                accessibilityLabel="Select all variants"
                checked={on(everything)}
                onInput={toggleAll}
              />
            </s-table-header>
            <s-table-header listSlot="primary">Variant</s-table-header>
            <s-table-header>Metal</s-table-header>
            <s-table-header format="numeric">Weight (g)</s-table-header>
            {sizeRule ? (
              <s-table-header format="currency">Size charge</s-table-header>
            ) : null}
            <s-table-header format="currency">On store now</s-table-header>
            <s-table-header format="currency">Customer pays</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {variants.map((variant) => (
              <s-table-row key={variant.id}>
                <s-table-cell>
                  <s-checkbox
                    accessibilityLabel={`Select ${variant.title}`}
                    checked={on(selected.includes(variant.id))}
                    onInput={() => toggle(variant.id)}
                  />
                </s-table-cell>
                <s-table-cell>
                  <s-link href={`/app/products/${id}/${variant.id}`}>
                    {variant.title}
                  </s-link>
                  {variant.problem ? (
                    <s-paragraph tone="critical">{variant.problem}</s-paragraph>
                  ) : null}
                </s-table-cell>
                <s-table-cell>
                  {variant.ready ? (
                    variant.metal
                  ) : (
                    <s-badge tone="warning">Not set up</s-badge>
                  )}
                </s-table-cell>
                <s-table-cell>{variant.weight ?? "–"}</s-table-cell>
                {sizeRule ? (
                  <s-table-cell>
                    {variant.sizeCharge === null
                      ? "–"
                      : formatMoney(variant.sizeCharge, currency)}
                  </s-table-cell>
                ) : null}
                <s-table-cell>
                  {formatMoney(variant.price, currency)}
                </s-table-cell>
                <s-table-cell>
                  {variant.newPrice !== null &&
                  variant.newPrice !== variant.price ? (
                    <s-text type="strong">
                      {formatMoney(variant.newPrice, currency)}
                    </s-text>
                  ) : (
                    formatMoney(variant.newPrice, currency)
                  )}
                </s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      </s-section>

      <SizePricing options={options} rule={sizeRule} currency={currency} />

      <s-section slot="aside" heading="Prices">
        <s-stack gap="base">
          <s-text color="subdued">{updateNote}</s-text>
          <s-button
            variant="primary"
            loading={busy}
            disabled={on(job || !changed.length)}
            onClick={() => send("update")}
          >
            Update this product
          </s-button>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="Copy details">
        {ready.length ? (
          <s-stack gap="base">
            <Select
              label="Copy from"
              value={copyFrom}
              onInput={(event) => setSource(event.currentTarget.value)}
            >
              {ready.map((variant) => (
                <s-option key={variant.id} value={variant.id}>
                  {variant.title}
                </s-option>
              ))}
            </Select>
            <s-checkbox
              label="Keep each variant's own metal and purity"
              checked={on(keepMetal)}
              onInput={() => setKeepMetal((value) => !value)}
            />
            <s-button
              loading={busy}
              disabled={on(!selected.length)}
              onClick={() =>
                send("copy", {
                  source: copyFrom,
                  keepMetal: String(keepMetal),
                })
              }
            >
              Copy to {selected.length} selected
            </s-button>
            <s-button
              tone="critical"
              variant="tertiary"
              loading={busy}
              disabled={on(!selected.length)}
              onClick={() => send("clear")}
            >
              Clear details from selected
            </s-button>
          </s-stack>
        ) : (
          <s-text color="subdued">
            Open a variant to set it up. Then you can copy its details to the
            rest.
          </s-text>
        )}
      </s-section>
    </s-page>
  );
}

// Ring size pricing: (size - starting size) x amount per size, GST included.
function SizePricing({ options, rule, currency }) {
  const sizeOption =
    rule?.option ??
    options.find((name) => /size/i.test(name)) ??
    options[0] ??
    "";
  return (
    <s-section heading="Size pricing">
      {options.length ? (
        <SaveForm>
          {(errors) => (
            <>
              <input type="hidden" name="intent" value="size" />
              <s-text color="subdued">
                Bigger sizes cost more: each size above the starting size adds
                the amount below, GST included. Leave the amount blank to turn
                this off.
              </s-text>
              <Fields>
                <Select
                  label="Size option"
                  name="option"
                  value={sizeOption}
                  error={errors.option}
                >
                  {options.map((name) => (
                    <s-option key={name} value={name}>
                      {name}
                    </s-option>
                  ))}
                </Select>
                <NumberInput
                  label="Starting size"
                  name="start"
                  value={rule?.start ?? 5}
                  error={errors.start}
                />
                <NumberInput
                  label="Add per size"
                  name="step"
                  value={rule?.step}
                  error={errors.step}
                  suffix={currency}
                />
              </Fields>
              <s-choice-list
                label="Sizes below the starting size"
                name="smaller"
              >
                {SMALLER.map((choice) => (
                  <s-choice
                    key={choice.id}
                    value={choice.id}
                    selected={on((rule?.smaller ?? "same") === choice.id)}
                  >
                    {choice.label}
                  </s-choice>
                ))}
              </s-choice-list>
              <s-checkbox
                name="fromStart"
                label="Price every size from the starting size's details"
                details="Weight, making and diamonds come from the starting size (in the same metal and colour), so sizes differ only by the amount per size. Leave off to use each size's own details."
                defaultChecked={on(rule?.fromStart)}
              />
            </>
          )}
        </SaveForm>
      ) : (
        <s-text color="subdued">
          This product has no options such as a ring size.
        </s-text>
      )}
    </s-section>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
