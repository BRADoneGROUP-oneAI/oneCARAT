import { useRef, useState } from "react";
import { metalLabel, rateKeyLabel } from "../lib/metals";
import { formatMoney, toNumber } from "../lib/numbers";
import {
  MAX_AUTOMATIC_MOVE_PERCENT,
  largestMove,
  withPurities,
} from "../lib/rates";
import { Fields, NumberInput, on, useFormChange } from "./ui";

// The metal rates on the dashboard. `updater` runs the price update and
// `actions` loads live rates.
export function RatesForm({ data, updater, actions }) {
  const { keys, currency, settings, current, live, auto, job } = data;
  const formRef = useRef(null);
  const [warning, setWarning] = useState(null);
  const filled = actions.data?.fill;
  const missing = actions.data?.missing ?? data.missing;
  const errors = updater.data?.errors ?? {};
  const valueOf = (key) => filled?.[key] ?? current[key] ?? live[key];
  const field = (form, name) => form.querySelector(`[name="${name}"]`);

  useFormChange(formRef, (form, event) => {
    setWarning(null);
    const name = event.target?.getAttribute?.("name") ?? "";
    if (!name.startsWith("rate.")) return;
    const key = name.slice("rate.".length);

    // A rate you type stays yours, so automatic updates must not replace it
    if (auto.enabled) field(form, `lock.${key}`).checked = true;

    // The other gold rates follow 24K unless they are kept
    const gold24 = key === "gold24" ? toNumber(event.target.value) : null;
    if (!(gold24 > 0)) return;
    const purities = withPurities({ gold24 }, { ...settings, lockedRates: {} });
    for (const [purity, rate] of Object.entries(purities)) {
      if (purity === "gold24" || field(form, `lock.${purity}`)?.checked)
        continue;
      const input = field(form, `rate.${purity}`);
      if (input) input.value = String(rate);
    }
  });

  const submit = (event) => {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    const next = Object.fromEntries(
      keys.map((key) => [key, toNumber(body.get(`rate.${key}`))]),
    );
    const move = largestMove(current, next);
    if (
      !warning &&
      move &&
      Math.abs(move.percent) > MAX_AUTOMATIC_MOVE_PERCENT
    ) {
      setWarning(move);
      return;
    }
    setWarning(null);
    body.set("intent", "update");
    updater.submit(body, { method: "post" });
  };

  const liveHint = (key) =>
    live[key] && !settings.lockedRates[key] && live[key] !== valueOf(key)
      ? `Live: ${formatMoney(live[key], currency)}`
      : undefined;
  const loadingLive =
    actions.state !== "idle" && actions.formData?.get("intent") === "live";

  return (
    <s-section heading="Metal rates per gram">
      <form ref={formRef} onSubmit={submit}>
        <s-stack gap="base">
          <s-text color="subdued">
            {data.ratesUpdatedAt
              ? `Last used to update prices on ${data.ratesUpdatedAt}.`
              : "Not used to update prices yet."}
            {data.liveAt ? ` Live rates are from ${data.liveAt}.` : ""}
          </s-text>
          {missing.length ? (
            <s-banner tone="warning">
              There is no live rate for{" "}
              {missing
                .map((metal) => metalLabel(metal).toLowerCase())
                .join(", ")}
              . Type one if you sell it.
            </s-banner>
          ) : null}
          <Fields min={200}>
            {keys.map((key) => (
              <s-stack key={key} gap="small-300">
                <NumberInput
                  label={rateKeyLabel(key)}
                  name={`rate.${key}`}
                  value={valueOf(key)}
                  suffix={currency}
                  error={errors[key]}
                  required={on(key === "gold24")}
                  details={liveHint(key)}
                />
                <s-checkbox
                  label="Keep this rate"
                  accessibilityLabel={`Keep this rate for ${rateKeyLabel(key)}`}
                  name={`lock.${key}`}
                  checked={on(settings.lockedRates[key])}
                />
              </s-stack>
            ))}
          </Fields>
          <s-text color="subdued">
            Automatic updates never change a rate you choose to keep.
          </s-text>
          {warning ? (
            <s-banner tone="warning" heading="Check this rate">
              {rateKeyLabel(warning.key)} is{" "}
              {Math.abs(warning.percent).toFixed(1)}%{" "}
              {warning.percent > 0 ? "higher" : "lower"} than last time. Press
              the button again if it is right.
            </s-banner>
          ) : null}
          <s-stack direction="inline" gap="small-200" justifyContent="end">
            <s-button
              loading={on(loadingLive)}
              onClick={() =>
                actions.submit({ intent: "live" }, { method: "post" })
              }
            >
              Get live rates
            </s-button>
            <s-button
              type="submit"
              variant="primary"
              disabled={on(job || data.ready === 0)}
              loading={on(updater.state !== "idle")}
            >
              {warning ? "Yes, update prices" : "Update prices"}
            </s-button>
          </s-stack>
        </s-stack>
      </form>
    </s-section>
  );
}
