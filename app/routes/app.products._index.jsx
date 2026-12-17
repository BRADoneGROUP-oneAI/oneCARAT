import { useEffect, useRef, useState } from "react";
import { Form, useLoaderData, useNavigation, useSubmit } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { Select, SetupBadge, on, useFormChange } from "../components/ui";
import { listProducts } from "../services/catalog.server";
import { appContext } from "../services/context.server";

const STATES = ["ready", "partial", "missing"];

export const loader = async ({ request }) => {
  const { shop, gql } = await appContext(request);
  const query = new URL(request.url).searchParams;
  const search = (query.get("search") ?? "").slice(0, 100);
  const state = STATES.includes(query.get("state")) ? query.get("state") : "";
  const list = await listProducts({
    gql,
    shop: shop.shop,
    search,
    state,
    after: query.get("after"),
    before: query.get("before"),
    page: Math.max(1, Number.parseInt(query.get("page"), 10) || 1),
  });
  return { ...list, search, state };
};

export default function Products() {
  const { products, next, previous, search, state } = useLoaderData();
  const formRef = useRef(null);
  const submit = useSubmit();
  const loading = useNavigation().state !== "idle";

  // The search box keeps its own text, so results arriving while someone is
  // still typing never overwrite it
  const [startingSearch] = useState(search);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useFormChange(formRef, (form, event) => {
    clearTimeout(timer.current);
    const find = () => {
      const body = new FormData(form);
      if (body.get("search") === search && body.get("state") === state) return;
      submit(body, { method: "get", replace: true });
    };
    if (event.type === "change") find();
    else timer.current = setTimeout(find, 400);
  });
  const go = (cursor) =>
    submit({ search, state, ...cursor }, { method: "get" });

  return (
    <s-page heading="Products">
      <s-section padding="none" accessibilityLabel="Products">
        <s-box padding="base">
          <Form ref={formRef} method="get">
            <s-grid gridTemplateColumns="2fr 1fr" gap="small-200">
              <s-search-field
                label="Search products"
                labelAccessibilityVisibility="exclusive"
                placeholder="Search products"
                name="search"
                value={startingSearch}
              />
              <Select
                label="Status"
                labelAccessibilityVisibility="exclusive"
                name="state"
                value={state}
              >
                <s-option value="">All products</s-option>
                <s-option value="ready">Set up</s-option>
                <s-option value="partial">Partly set up</s-option>
                <s-option value="missing">Not set up</s-option>
              </Select>
            </s-grid>
          </Form>
        </s-box>
        {products.length ? (
          <s-table
            paginate
            loading={on(loading)}
            hasNextPage={on(next)}
            hasPreviousPage={on(previous)}
            onNextPage={() => go(next)}
            onPreviousPage={() => go(previous)}
          >
            <s-table-header-row>
              <s-table-header listSlot="primary">Product</s-table-header>
              <s-table-header>Status</s-table-header>
              <s-table-header format="numeric">Variants set up</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {products.map((product) => (
                <s-table-row
                  key={product.id}
                  clickDelegate={`product-${product.id}`}
                >
                  <s-table-cell>
                    <s-stack
                      direction="inline"
                      gap="small-200"
                      alignItems="center"
                    >
                      <s-thumbnail
                        src={product.image ?? undefined}
                        alt=""
                        size="small-200"
                      />
                      <s-link
                        id={`product-${product.id}`}
                        href={`/app/products/${product.id}`}
                      >
                        {product.title}
                      </s-link>
                      {product.status === "ACTIVE" ? null : (
                        <s-badge>{product.status.toLowerCase()}</s-badge>
                      )}
                    </s-stack>
                  </s-table-cell>
                  <s-table-cell>
                    <SetupBadge state={product.state} />
                  </s-table-cell>
                  <s-table-cell>
                    {product.configured} of {product.variants}
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        ) : (
          <s-box padding="large">
            <s-stack alignItems="center" gap="base">
              <s-text color="subdued">No products match.</s-text>
              {next ? (
                <s-button onClick={() => go(next)}>Keep looking</s-button>
              ) : null}
            </s-stack>
          </s-box>
        )}
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
