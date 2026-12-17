import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SAVED, SettingsPage } from "../components/settings-page";
import { Fields, NumberInput, SaveForm, Select, on } from "../components/ui";
import { KARATS } from "../lib/metals";
import { toNumber } from "../lib/numbers";
import { ROUNDING_STEPS } from "../lib/settings";
import { appContext } from "../services/context.server";
import { saveSettings } from "../services/shop.server";

export const loader = async ({ request }) => {
  const { shop } = await appContext(request);
  return { settings: shop.settings, currency: shop.currency };
};

export const action = async ({ request }) => {
  const { shop } = await appContext(request);
  const form = await request.formData();
  const errors = {};

  const purities = { 24: { enabled: true, percent: 100 } };
  for (const karat of KARATS.filter((value) => value !== 24)) {
    const percent = toNumber(form.get(`percent.${karat}`));
    if (!(percent > 0 && percent <= 100))
      errors[`percent.${karat}`] = "Enter a number from 1 to 100";
    purities[karat] = {
      enabled: form.has(`enabled.${karat}`),
      percent,
    };
  }
  const taxPct = toNumber(form.get("taxPct"));
  if (!(taxPct >= 0 && taxPct <= 100))
    errors.taxPct = "Enter a number from 0 to 100";
  if (Object.keys(errors).length)
    return { errors, problem: "Check the highlighted fields." };

  await saveSettings(shop, {
    purities,
    metalDecimals: Number(form.get("metalDecimals")),
    priceStep: Number(form.get("priceStep")),
    taxEnabled: form.has("taxEnabled"),
    manageCompareAt: form.has("manageCompareAt"),
    bottomPriceEnabled: form.has("bottomPriceEnabled"),
    defaults: { ...shop.settings.defaults, taxPct },
  });
  return SAVED;
};

export default function General() {
  const { settings, currency } = useLoaderData();
  return (
    <SettingsPage heading="General">
      <SaveForm>
        {(errors) => (
          <>
            <s-section heading="Gold purities">
              <s-stack gap="base">
                <s-text color="subdued">
                  Choose what you sell. Each rate is this percentage of the 24K
                  rate.
                </s-text>
                <Fields>
                  {KARATS.filter((karat) => karat !== 24).map((karat) => (
                    <s-stack key={karat} gap="small-300">
                      <NumberInput
                        label={`${karat}K`}
                        name={`percent.${karat}`}
                        value={settings.purities[karat].percent}
                        suffix="%"
                        error={errors[`percent.${karat}`]}
                      />
                      <s-checkbox
                        label={`Sell ${karat}K`}
                        name={`enabled.${karat}`}
                        checked={on(settings.purities[karat].enabled)}
                      />
                    </s-stack>
                  ))}
                </Fields>
              </s-stack>
            </s-section>

            <s-section heading="Rounding">
              <Fields>
                <Select
                  label="Round prices to the nearest"
                  name="priceStep"
                  value={String(settings.priceStep)}
                >
                  {ROUNDING_STEPS.map((step) => (
                    <s-option key={step} value={String(step)}>
                      {currency} {step}
                    </s-option>
                  ))}
                </Select>
                <Select
                  label="Decimals in metal rates"
                  name="metalDecimals"
                  value={String(settings.metalDecimals)}
                >
                  {[0, 1, 2, 3, 4].map((count) => (
                    <s-option key={count} value={String(count)}>
                      {String(count)}
                    </s-option>
                  ))}
                </Select>
              </Fields>
            </s-section>

            <s-section heading="Tax">
              <s-stack gap="base">
                <s-checkbox
                  label="Add tax to prices"
                  name="taxEnabled"
                  checked={on(settings.taxEnabled)}
                />
                <Fields>
                  <NumberInput
                    label="Default tax"
                    name="taxPct"
                    value={settings.defaults.taxPct}
                    suffix="%"
                    error={errors.taxPct}
                  />
                </Fields>
              </s-stack>
            </s-section>

            <s-section heading="Compare-at and lowest prices">
              <s-stack gap="base">
                <s-checkbox
                  label="Set compare-at prices"
                  name="manageCompareAt"
                  checked={on(settings.manageCompareAt)}
                  details="Shows the price before discounts, or your compare-at margin. This replaces compare-at prices already in Shopify on variants you have set up."
                />
                <s-checkbox
                  label="Use a lowest selling price"
                  name="bottomPriceEnabled"
                  checked={on(settings.bottomPriceEnabled)}
                  details="Adds a field to each variant. The price never goes below it."
                />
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
