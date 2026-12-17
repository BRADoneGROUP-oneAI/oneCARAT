import { formatMoney } from "../lib/numbers";
import { calculatePrice } from "../lib/pricing";
import { isReady } from "../lib/setup";

const BIG_CHANGE_PERCENT = 25;

// Shows the price as the merchant types, using the same calculation as the
// real update.
export function PricePreview({
  draft,
  price,
  rates,
  settings,
  stones,
  currency,
  live,
  size,
  pricedFrom,
}) {
  return (
    <s-section slot="aside" heading="Price preview">
      <s-stack gap="base">
        {pricedFrom?.title ? (
          <s-banner tone="info">
            This size is priced from {pricedFrom.title}&apos;s details plus the
            size charge. Changes here only count if you turn that setting off on
            the product page.
          </s-banner>
        ) : null}
        <Result
          {...{ price, rates, settings, stones, currency, size }}
          draft={pricedFrom?.setup ?? draft}
          problem={pricedFrom?.problem}
        />
        {rates.gold24 > 0 ? (
          <s-text color="subdued">
            {live
              ? "Uses today's live rates"
              : "Uses the rates from your last update"}
          </s-text>
        ) : null}
      </s-stack>
    </s-section>
  );
}

function Result({
  draft,
  price,
  rates,
  settings,
  stones,
  currency,
  size,
  problem,
}) {
  if (problem) return <s-text tone="critical">{problem}</s-text>;
  if (!(rates.gold24 > 0))
    return (
      <s-text color="subdued">
        Enter your metal rates on the dashboard to see a preview here.
      </s-text>
    );
  if (!isReady(draft))
    return (
      <s-text color="subdued">
        Fill in the metal and weight to see the price.
      </s-text>
    );

  if (size?.problem) return <s-text tone="critical">{size.problem}</s-text>;
  const result = calculatePrice(draft, {
    rates,
    settings,
    stones,
    sizeCharge: size?.amount ?? 0,
  });
  if (!result.ok) return <s-text tone="critical">{result.problem}</s-text>;

  const change = price > 0 ? ((result.price - price) / price) * 100 : 0;
  const money = (value) => formatMoney(value, currency);
  return (
    <s-stack gap="small-200">
      {result.breakup.rows.map((row, index) => (
        <Row
          key={`${row.key}-${index}`}
          label={row.label}
          value={money(row.amount)}
        />
      ))}
      <s-divider />
      <Row label="New price" value={money(result.price)} strong />
      {result.compareAtPrice ? (
        <Row label="Compare-at price" value={money(result.compareAtPrice)} />
      ) : null}
      <Row label="Price now" value={money(price)} />
      {Math.abs(change) > BIG_CHANGE_PERCENT ? (
        <s-banner tone="warning">
          This is {Math.abs(change).toFixed(0)}%{" "}
          {change > 0 ? "higher" : "lower"} than the price now. Check the
          numbers before saving.
        </s-banner>
      ) : null}
    </s-stack>
  );
}

function Row({ label, value, strong }) {
  const type = strong ? "strong" : undefined;
  return (
    <s-grid gridTemplateColumns="1fr auto" gap="small-200">
      <s-text type={type}>{label}</s-text>
      <s-text type={type}>{value}</s-text>
    </s-grid>
  );
}
