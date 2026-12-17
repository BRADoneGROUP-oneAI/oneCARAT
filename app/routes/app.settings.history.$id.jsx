import { data, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { StatusBadge } from "../components/ui";
import { rateKeyLabel } from "../lib/metals";
import { formatMoney } from "../lib/numbers";
import { idNumber } from "../services/catalog.server";
import { appContext } from "../services/context.server";
import { findJob } from "../services/jobView.server";

export const loader = async ({ request, params }) => {
  const { shop } = await appContext(request);
  const job = await findJob(shop, params.id);
  if (!job || !["update", "undo"].includes(job.type))
    throw data("This update is no longer in your history", { status: 404 });
  return {
    currency: shop.currency,
    job: {
      id: job.id,
      when: job.when,
      status: job.status,
      message: job.message,
      rates: Object.entries(job.rates ?? {}),
    },
    issues: (job.result?.issues ?? []).map((issue) => ({
      ...issue,
      key: issue.variantId,
      href: `/app/products/${idNumber(issue.productId)}/${idNumber(issue.variantId)}`,
    })),
  };
};

export default function Update() {
  const { job, issues, currency } = useLoaderData();
  return (
    <s-page heading={job.when}>
      <s-link slot="breadcrumb-actions" href="/app/settings/history">
        Update history
      </s-link>
      <s-section heading="Result">
        <s-stack gap="small-200">
          <s-stack direction="inline">
            <StatusBadge status={job.status} />
          </s-stack>
          <s-text>{job.message}</s-text>
        </s-stack>
      </s-section>

      {issues.length ? (
        <s-section heading="To fix">
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Variant</s-table-header>
              <s-table-header>Problem</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {issues.map((issue) => (
                <s-table-row key={issue.key}>
                  <s-table-cell>
                    <s-link href={issue.href}>
                      {issue.title || "Open variant"}
                    </s-link>
                  </s-table-cell>
                  <s-table-cell>{issue.problem}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      ) : null}

      {job.rates.length ? (
        <s-section heading="Rates per gram">
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Metal</s-table-header>
              <s-table-header format="currency">Rate</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {job.rates.map(([key, rate]) => (
                <s-table-row key={key}>
                  <s-table-cell>{rateKeyLabel(key)}</s-table-cell>
                  <s-table-cell>{formatMoney(rate, currency)}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      ) : null}
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
