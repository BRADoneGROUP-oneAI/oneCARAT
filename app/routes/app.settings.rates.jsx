import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SAVED, SettingsPage } from "../components/settings-page";
import { NumberInput, SaveForm, Select, on } from "../components/ui";
import { METALS } from "../lib/metals";
import { formatMoney, toNumber } from "../lib/numbers";
import { marketRate } from "../lib/rates";
import { RATE_SOURCES } from "../lib/settings";
import { appContext } from "../services/context.server";
import { latestSnapshot } from "../services/rates.server";
import { saveSettings } from "../services/shop.server";

export const loader = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  const snapshot = await latestSnapshot();
  return {
    settings: shop.settings,
    currency: shop.currency,
    hasFloors: plan.floors,
    market: Object.fromEntries(
      METALS.map(({ id }) => [
        id,
        marketRate(snapshot, id, shop.settings.sources[id], shop.currency),
      ]),
    ),
  };
};

export const action = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  const form = await request.formData();
  const errors = {};
  const sources = {};
  const markups = {};
  const floors = {};

  for (const { id } of METALS) {
    sources[id] = form.get(`source.${id}`);
    markups[id] = toNumber(form.get(`markup.${id}`)) ?? 0;
    if (!(markups[id] >= -50 && markups[id] <= 200))
      errors[`markup.${id}`] = "Enter a number from -50 to 200";
    floors[id] = plan.floors
      ? toNumber(form.get(`floor.${id}`))
      : shop.settings.floors[id];
    if (floors[id] !== null && !(floors[id] > 0))
      errors[`floor.${id}`] = "Enter a rate above 0, or leave it blank";
  }
  if (Object.keys(errors).length)
    return { errors, problem: "Check the highlighted fields." };

  await saveSettings(shop, {
    sources,
    markups,
    floors,
    floorsEnabled: plan.floors
      ? form.has("floorsEnabled")
      : shop.settings.floorsEnabled,
  });
  return SAVED;
};

export default function Rates() {
  const { settings, currency, hasFloors, market } = useLoaderData();
  return (
    <SettingsPage heading="Metal rates">
      <SaveForm>
        {(errors) => (
          <>
            <s-section heading="Live rates and markup">
              <s-stack gap="base">
                <s-text color="subdued">
                  Trade rates are usually lower than what jewellers quote to
                  customers. Your markup closes that gap. Compare the result
                  with your local rate before you turn on automatic updates.
                </s-text>
                {METALS.map(({ id, label }) => (
                  <s-grid key={id} gridTemplateColumns="1fr 1fr" gap="base">
                    <Select
                      label={`${label} rate from`}
                      name={`source.${id}`}
                      value={settings.sources[id]}
                      details={
                        market[id]
                          ? `${formatMoney(market[id], currency, 2)} per gram before markup`
                          : "No live rate from this source right now"
                      }
                    >
                      {RATE_SOURCES[id].map((source) => (
                        <s-option key={source.id} value={source.id}>
                          {source.label}
                        </s-option>
                      ))}
                    </Select>
                    <NumberInput
                      label={`${label} markup`}
                      name={`markup.${id}`}
                      value={settings.markups[id]}
                      min={-50}
                      max={200}
                      suffix="%"
                      error={errors[`markup.${id}`]}
                      details={
                        market[id]
                          ? `${formatMoney(market[id] * (1 + settings.markups[id] / 100), currency, settings.metalDecimals)} per gram after markup`
                          : undefined
                      }
                    />
                  </s-grid>
                ))}
              </s-stack>
            </s-section>

            <s-section heading="Lowest rates">
              {hasFloors ? (
                <s-stack gap="base">
                  <s-checkbox
                    label="Never use a live rate below these"
                    name="floorsEnabled"
                    checked={on(settings.floorsEnabled)}
                    details="Protects your margin if the market drops. Leave a metal blank to follow the market."
                  />
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    {METALS.map(({ id, label }) => (
                      <NumberInput
                        key={id}
                        label={
                          id === "gold"
                            ? "Gold 24K per gram"
                            : `${label} per gram`
                        }
                        name={`floor.${id}`}
                        value={settings.floors[id]}
                        suffix={currency}
                        error={errors[`floor.${id}`]}
                      />
                    ))}
                  </s-grid>
                </s-stack>
              ) : (
                <s-text color="subdued">
                  Lowest rates are not included in your plan.
                </s-text>
              )}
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
