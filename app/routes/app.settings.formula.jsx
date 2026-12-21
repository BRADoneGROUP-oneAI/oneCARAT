import { useState } from "react";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SAVED, SettingsPage } from "../components/settings-page";
import { Fields, NumberInput, SaveForm, Select } from "../components/ui";
import { toNumber, formatCount } from "../lib/numbers";
import { appContext } from "../services/context.server";
import { saveSettings } from "../services/shop.server";

const DEFAULTS = {
  making: { label: "Making charge", max: 1e9 },
  wastagePct: { label: "Wastage", max: 100 },
  markupPct: { label: "Markup", max: 1000 },
};

export const loader = async ({ request }) => {
  const { shop } = await appContext(request);
  return { settings: shop.settings, currency: shop.currency };
};

export const action = async ({ request }) => {
  const { shop } = await appContext(request);
  const form = await request.formData();
  const errors = {};
  const defaults = { ...shop.settings.defaults };
  for (const [name, { max }] of Object.entries(DEFAULTS)) {
    const value = toNumber(form.get(name));
    if (value !== null && !(value >= 0 && value <= max))
      errors[name] = `Enter a number from 0 to ${formatCount(max)}`;
    defaults[name] = value;
  }
  if (Object.keys(errors).length)
    return { errors, problem: "Check the highlighted fields." };

  await saveSettings(shop, {
    makingUnit: form.get("makingUnit"),
    shippingUnit: form.get("shippingUnit"),
    markupBase: form.get("markupBase"),
    defaults,
  });
  return SAVED;
};

const MARKUP_BASES = {
  everything: "Everything before tax",
  metal: "Metal only",
  metal_making: "Metal, wastage and making",
};

function formulaSteps({ makingUnit, shippingUnit, markupBase, taxEnabled }) {
  return [
    "Metal: rate per gram × metal weight",
    "Wastage: % of metal",
    makingUnit === "percent"
      ? "Making: % of metal + fixed making charge − making discount"
      : "Making: charge per gram × metal weight + fixed making charge − making discount",
    "Stones: diamonds − diamond discount + moissanite + gemstones",
    shippingUnit === "percent"
      ? "Shipping: % of everything so far"
      : "Shipping: a fixed amount",
    "Other charges",
    `Markup: % of ${MARKUP_BASES[markupBase].toLowerCase()}`,
    ...(taxEnabled ? ["Tax: % of everything above"] : []),
  ];
}

export default function Formula() {
  const { settings, currency } = useLoaderData();
  const [draft, setDraft] = useState(settings);
  const changed = (form) => {
    const values = new FormData(form);
    setDraft({
      ...settings,
      makingUnit: values.get("makingUnit"),
      shippingUnit: values.get("shippingUnit"),
      markupBase: values.get("markupBase"),
    });
  };
  return (
    <SettingsPage heading="Price formula">
      <SaveForm onChange={changed} onReset={() => setDraft(settings)}>
        {(errors) => (
          <>
            <s-section heading="Your formula">
              <s-stack gap="small-200">
                <s-text>The price adds up, in this order:</s-text>
                <s-ordered-list>
                  {formulaSteps(draft).map((step) => (
                    <s-list-item key={step}>{step}</s-list-item>
                  ))}
                </s-ordered-list>
              </s-stack>
            </s-section>
            <s-section heading="How charges work">
              <Fields>
                <Select
                  label="Making charge is"
                  name="makingUnit"
                  value={settings.makingUnit}
                  details="Changing this changes what the making charge on every variant means"
                >
                  <s-option value="per_gram">An amount per gram</s-option>
                  <s-option value="percent">A % of the metal value</s-option>
                </Select>
                <Select
                  label="Shipping is"
                  name="shippingUnit"
                  value={settings.shippingUnit}
                >
                  <s-option value="percent">A percentage</s-option>
                  <s-option value="fixed">A fixed amount</s-option>
                </Select>
                <Select
                  label="Markup applies to"
                  name="markupBase"
                  value={settings.markupBase}
                >
                  {Object.entries(MARKUP_BASES).map(([value, label]) => (
                    <s-option key={value} value={value}>
                      {label}
                    </s-option>
                  ))}
                </Select>
              </Fields>
            </s-section>
            <s-section heading="Default charges">
              <s-stack gap="base">
                <s-text color="subdued">
                  Used when a variant leaves the field blank. Type 0 on a
                  variant to charge nothing.
                </s-text>
                <Fields>
                  {Object.entries(DEFAULTS).map(([name, { label }]) => (
                    <NumberInput
                      key={name}
                      label={label}
                      name={name}
                      value={settings.defaults[name]}
                      error={errors[name]}
                      suffix={
                        name === "making" && draft.makingUnit === "per_gram"
                          ? currency
                          : "%"
                      }
                    />
                  ))}
                </Fields>
              </s-stack>
            </s-section>
          </>
        )}
      </SaveForm>
    </SettingsPage>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
