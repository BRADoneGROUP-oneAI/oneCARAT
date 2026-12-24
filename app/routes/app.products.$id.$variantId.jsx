import { useState } from "react";
import { data, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { PricePreview } from "../components/price-preview";
import { ProductLinks } from "../components/product-links";
import { Fields, NumberInput, SaveForm, Select } from "../components/ui";
import { StoneNote } from "../components/stone-assign";
import { stoneLabel } from "../lib/stoneAssign";
import { METALS, enabledKarats, stoneSummary } from "../lib/metals";
import {
  emptySetup,
  guessMetal,
  parseSetup,
  setupFromForm,
} from "../lib/setup";
import { sizeChargeFor, startingVariant } from "../lib/sizing";
import { getProduct, variantGid } from "../services/catalog.server";
import { appContext } from "../services/context.server";
import { enqueueJob } from "../services/jobs.server";
import { displayRates } from "../services/rates.server";
import {
  countReady,
  saveSetups,
  stonesByCode,
} from "../services/setups.server";
import { getSizeRule } from "../services/sizeRules.server";
import { formatCount } from "../lib/numbers";

async function load(request, params) {
  const context = await appContext(request);
  const product = await getProduct({
    gql: context.gql,
    shop: context.shop.shop,
    id: params.id,
  });
  const variant = product?.variants.find(
    (item) => item.id === variantGid(params.variantId),
  );
  if (!variant)
    throw data("This variant no longer exists in Shopify", { status: 404 });
  return { ...context, product, variant };
}

export const loader = async ({ request, params }) => {
  const { shop, plan, product, variant } = await load(request, params);
  const stones = Object.values(await stonesByCode(shop.shop));
  const setup = { ...emptySetup(), ...(variant.setup ?? {}) };
  const guessed = !setup.metal;
  if (guessed) Object.assign(setup, guessMetal(variant.title, product.title));
  const sizeRule = await getSizeRule(shop.shop, product.id);

  return {
    productId: params.id,
    previewUrl: product.previewUrl,
    product: product.title,
    variant: { id: variant.id, title: variant.title, price: variant.price },
    size: sizeChargeFor(sizeRule, variant.selectedOptions),
    pricedFrom: pricedFrom(sizeRule, variant, product.variants),
    setup,
    guessed: guessed && Boolean(setup.metal),
    settings: shop.settings,
    ...(await displayRates(shop, plan)),
    currency: shop.currency,
    hasStones: plan.stones && stones.length > 0,
    stones: Object.fromEntries(
      stones.map((stone) => [
        stone.code,
        {
          id: stone.id,
          code: stone.code,
          title: stone.title,
          type: stone.type,
          slabs: stone.slabs,
          weight: stone.weight,
          placement: stone.placement,
          stoneCount: stone.stoneCount,
          details: stoneSummary(stone),
        },
      ]),
    ),
  };
};

export const action = async ({ request, params }) => {
  const { shop, plan, product, variant } = await load(request, params);
  const stones = await stonesByCode(shop.shop);
  const { setup, errors } = parseSetup(
    setupFromForm(await request.formData()),
    { stones },
  );
  if (!setup.metal) errors.metal ??= "Choose a metal";
  if (setup.metal === "gold" && !setup.purity)
    errors.purity ??= "Choose a purity";
  if (!(setup.weight > 0)) errors.weight ??= "Enter a weight above 0";
  if (Object.keys(errors).length)
    return { errors, problem: Object.values(errors)[0] };

  if (!variant.ready && (await countReady(shop.shop)) >= plan.variants)
    return {
      problem: `The ${plan.label} plan covers ${formatCount(plan.variants)} variants.`,
    };

  await saveSetups({
    shop: shop.shop,
    product: {
      id: product.id,
      title: product.title,
      variants: product.variants.length,
    },
    items: [
      {
        variantId: variant.id,
        variantTitle: variant.title,
        sku: variant.sku,
        setup,
      },
    ],
  });
  await enqueueJob({
    shop: shop.shop,
    type: "update",
    params: { productIds: [product.id] },
  });
  return { ok: true, toast: "Saved. The price is updating." };
};

// With "price every size from the starting size", the variant whose details
// set this one's price: { title, setup }, { problem }, or null for its own.
function pricedFrom(rule, variant, variants) {
  const from = startingVariant(
    rule,
    variant,
    variants.filter((item) => item.ready),
  );
  if (from.problem) return { problem: from.problem };
  if (from.id === variant.id) return null;
  const base = variants.find((item) => item.id === from.id);
  return { title: base.title, setup: base.setup };
}

export default function Variant() {
  const loaded = useLoaderData();
  return <VariantForm key={loaded.variant.id} {...loaded} />;
}

const numbered = (rows) => rows.map((row, id) => ({ ...row, id }));
const withNewRow = (rows) => [
  ...rows,
  { id: Math.max(-1, ...rows.map((row) => row.id)) + 1 },
];

function VariantForm(props) {
  const { product, productId, variant, setup, settings, currency, previewUrl } =
    props;
  const [draft, setDraft] = useState(setup);
  const [metal, setMetal] = useState(setup.metal ?? "");
  const karats = enabledKarats(settings);

  const read = (form) =>
    setDraft(
      parseSetup(setupFromForm(new FormData(form)), { stones: props.stones })
        .setup,
    );
  const changed = (form, event) => {
    if (event.target?.getAttribute?.("name") === "metal")
      setMetal(event.target.value);
    read(form);
  };
  const reset = () => {
    setDraft(setup);
    setMetal(setup.metal ?? "");
  };

  const perGram = settings.makingUnit === "per_gram";
  const hint = (value, unit = "") =>
    value === null ? undefined : `Blank uses your default, ${value}${unit}`;

  return (
    <s-page heading={variant.title}>
      <s-link slot="breadcrumb-actions" href={`/app/products/${productId}`}>
        {product}
      </s-link>
      <ProductLinks
        productId={productId}
        variantId={variant.id}
        previewUrl={previewUrl}
      />
      <SaveForm
        onChange={changed}
        onReset={reset}
        saveLabel="Save and update price"
      >
        {(errors) => {
          const input = (name, label, extra = {}) => (
            <NumberInput
              label={label}
              name={name}
              value={setup[name]}
              error={errors[name]}
              {...extra}
            />
          );
          return (
            <>
              <s-section heading="Metal">
                <s-stack gap="base">
                  {props.guessed ? (
                    <s-text color="subdued">
                      The metal is a guess from the name. Check it before
                      saving.
                    </s-text>
                  ) : null}
                  <Fields>
                    <Select
                      label="Metal"
                      name="metal"
                      value={setup.metal ?? ""}
                      placeholder="Choose"
                      required
                      error={errors.metal}
                    >
                      {METALS.map((item) => (
                        <s-option key={item.id} value={item.id}>
                          {item.label}
                        </s-option>
                      ))}
                    </Select>
                    {metal === "gold" ? (
                      <PuritySelect
                        label="Gold purity"
                        name="purity"
                        value={setup.purity}
                        karats={karats}
                        required
                        error={errors.purity}
                      />
                    ) : null}
                    {input("weight", "Metal weight", {
                      suffix: "g",
                      step: 0.01,
                      required: true,
                    })}
                  </Fields>
                  <ExtraMetals
                    saved={setup.extraMetals}
                    karats={karats}
                    error={errors.extraMetals}
                    onChange={read}
                  />
                </s-stack>
              </s-section>

              <s-section heading="Making charges">
                <Fields>
                  {input(
                    "making",
                    perGram ? "Making charge per gram" : "Making charge",
                    {
                      suffix: perGram ? currency : "%",
                      details: hint(
                        settings.defaults.making,
                        perGram ? "" : "%",
                      ),
                    },
                  )}
                  {input("makingFixed", "Fixed making charge", {
                    suffix: currency,
                  })}
                  {input("makingDiscountPct", "Making discount", {
                    suffix: "%",
                  })}
                  {input("wastagePct", "Wastage", {
                    suffix: "%",
                    details: hint(settings.defaults.wastagePct, "%"),
                  })}
                </Fields>
              </s-section>

              <s-section heading="Stones">
                <s-stack gap="base">
                  <Fields>
                    {input("diamondPrice", "Diamond price", {
                      suffix: currency,
                    })}
                    {input("diamondDiscountPct", "Diamond discount", {
                      suffix: "%",
                    })}
                    {input("moissanitePrice", "Moissanite price", {
                      suffix: currency,
                    })}
                    {input("gemstonePrice", "Gemstone price", {
                      suffix: currency,
                    })}
                  </Fields>
                  {props.hasStones ? (
                    <StoneRows
                      saved={setup.stones}
                      stones={props.stones}
                      error={errors.stones}
                      onChange={read}
                    />
                  ) : null}
                </s-stack>
              </s-section>

              <s-section heading="Other charges and limits">
                <Fields>
                  {input("shipping", "Shipping", {
                    suffix:
                      settings.shippingUnit === "percent" ? "%" : currency,
                  })}
                  {input("misc", "Other charges", { suffix: currency })}
                  {input("markupPct", "Markup", {
                    suffix: "%",
                    details: hint(settings.defaults.markupPct, "%"),
                  })}
                  {settings.taxEnabled
                    ? input("taxPct", settings.breakup.taxLabel, {
                        suffix: "%",
                        details: hint(settings.defaults.taxPct, "%"),
                      })
                    : null}
                  {settings.manageCompareAt
                    ? input("compareAtPct", "Compare-at margin", {
                        suffix: "%",
                        details: "Used when there is no discount",
                      })
                    : null}
                  {settings.bottomPriceEnabled
                    ? input("bottomPrice", "Lowest selling price", {
                        suffix: currency,
                      })
                    : null}
                </Fields>
              </s-section>

              <s-section heading="Notes">
                <s-text-area
                  label="Notes"
                  labelAccessibilityVisibility="exclusive"
                  name="notes"
                  value={setup.notes}
                  rows={2}
                  details="Only you can see these"
                />
              </s-section>
              <HiddenDetails setup={setup} settings={settings} {...props} />
            </>
          );
        }}
      </SaveForm>
      <PricePreview draft={draft} price={variant.price} {...props} />
    </s-page>
  );
}

// Details whose setting is turned off are not shown, but saving the form must
// not wipe them.
function HiddenDetails({ setup, settings, hasStones }) {
  const hidden = [
    !settings.taxEnabled && "taxPct",
    !settings.manageCompareAt && "compareAtPct",
    !settings.bottomPriceEnabled && "bottomPrice",
  ].filter(Boolean);
  return (
    <>
      {hidden.map((name) => (
        <input key={name} type="hidden" name={name} value={setup[name] ?? ""} />
      ))}
      {hasStones
        ? null
        : setup.stones.flatMap((stone, index) =>
            Object.entries(stone).map(([field, value]) => (
              <input
                key={`${index}-${field}`}
                type="hidden"
                name={`stone.${index}.${field}`}
                value={value}
              />
            )),
          )}
    </>
  );
}

function PuritySelect({ value, karats, ...rest }) {
  return (
    <Select value={value ? String(value) : ""} placeholder="Choose" {...rest}>
      {karats.map((karat) => (
        <s-option key={karat} value={String(karat)}>
          {karat}K
        </s-option>
      ))}
    </Select>
  );
}

// Tells the preview about added and removed rows once they are on the page.
function useRows(saved, onChange) {
  const [rows, setRows] = useState(() => numbered(saved));
  const change = (update) => (event) => {
    const form = event.currentTarget.closest("form");
    setRows(update);
    setTimeout(() => onChange(form), 50);
  };
  return {
    rows,
    add: change(withNewRow),
    remove: (id) => change((list) => list.filter((row) => row.id !== id)),
  };
}

function ExtraMetals({ saved, karats, error, onChange }) {
  const { rows, add, remove } = useRows(saved, onChange);
  return (
    <>
      {rows.map((row) => (
        <ExtraMetal
          key={row.id}
          row={row}
          karats={karats}
          onRemove={remove(row.id)}
        />
      ))}
      {error ? <s-text tone="critical">{error}</s-text> : null}
      <s-stack direction="inline">
        <s-button icon="plus" variant="tertiary" onClick={add}>
          Add a second metal
        </s-button>
      </s-stack>
    </>
  );
}

function ExtraMetal({ row, karats, onRemove }) {
  const [metal, setMetal] = useState(row.metal ?? "");
  return (
    <s-grid
      gridTemplateColumns="1fr 1fr 1fr auto"
      gap="small-200"
      alignItems="end"
    >
      <Select
        label="Second metal"
        name={`extra.${row.id}.metal`}
        value={row.metal ?? ""}
        placeholder="Choose"
        onInput={(event) => setMetal(event.currentTarget.value)}
      >
        {METALS.map((item) => (
          <s-option key={item.id} value={item.id}>
            {item.label}
          </s-option>
        ))}
      </Select>
      {metal === "gold" ? (
        <PuritySelect
          label="Purity"
          name={`extra.${row.id}.purity`}
          value={row.purity}
          karats={karats}
        />
      ) : (
        <s-box />
      )}
      <NumberInput
        label="Weight"
        name={`extra.${row.id}.weight`}
        value={row.weight}
        suffix="g"
        step={0.01}
      />
      <s-button
        icon="delete"
        accessibilityLabel="Remove this metal"
        onClick={onRemove}
      />
    </s-grid>
  );
}

function StoneRows({ saved, stones, error, onChange }) {
  const { rows, add, remove } = useRows(saved, onChange);
  return (
    <>
      <s-text color="subdued">
        You can also use your stone list. Its prices are added to the ones
        above.
      </s-text>
      {rows.map((row) => (
        <StoneRow
          key={row.id}
          row={row}
          stones={stones}
          onChange={onChange}
          onRemove={remove(row.id)}
        />
      ))}
      {error ? <s-text tone="critical">{error}</s-text> : null}
      <s-stack direction="inline">
        <s-button icon="plus" variant="tertiary" onClick={add}>
          Add a stone
        </s-button>
      </s-stack>
    </>
  );
}

// One stone row. Picking a stone fills in its carat weight and, for side
// stones, how many, from the stone list. Both can still be changed.
function StoneRow({ row, stones, onChange, onRemove }) {
  const [values, setValues] = useState({
    code: row.code ?? "",
    weight: row.weight ?? "",
    count: row.count ?? 1,
  });
  // Bumped when a pick fills the fields, so they show the new values
  const [filled, setFilled] = useState(0);
  const stone = stones[values.code];
  const pick = (event) => {
    const code = event.currentTarget.value;
    const form = event.currentTarget.closest("form");
    // What is in the fields now, kept when the stone has nothing to fill in
    const typed = new FormData(form);
    const picked = stones[code];
    setValues({
      code,
      weight: picked?.weight ?? typed.get(`stone.${row.id}.weight`) ?? "",
      count:
        picked?.placement === "side" && picked.stoneCount
          ? picked.stoneCount
          : picked
            ? 1
            : (typed.get(`stone.${row.id}.count`) ?? 1),
    });
    setFilled((value) => value + 1);
    setTimeout(() => onChange(form), 50);
  };
  return (
    <s-stack gap="small-100">
      <s-grid
        gridTemplateColumns="minmax(200px, 2fr) minmax(100px, 1fr) minmax(80px, 1fr) auto"
        gap="small-200"
        alignItems="end"
      >
        <Select
          label="Stone"
          name={`stone.${row.id}.code`}
          value={values.code}
          placeholder="Choose a stone"
          onInput={pick}
        >
          {Object.values(stones).map((item) => (
            <s-option key={item.code} value={item.code}>
              {stoneLabel(item)}
            </s-option>
          ))}
        </Select>
        <NumberInput
          key={`weight-${filled}`}
          label="Carats each"
          name={`stone.${row.id}.weight`}
          value={values.weight}
          step={0.01}
          onInput={(event) => {
            const weight = event.currentTarget.value;
            setValues((current) => ({ ...current, weight }));
          }}
        />
        <NumberInput
          key={`count-${filled}`}
          label="How many"
          name={`stone.${row.id}.count`}
          value={values.count}
          inputMode="numeric"
        />
        <s-button
          icon="delete"
          accessibilityLabel="Remove this stone"
          onClick={onRemove}
        />
      </s-grid>
      <StoneNote stone={stone} weight={values.weight} />
    </s-stack>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
