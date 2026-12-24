import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { StoneTable } from "../components/stone-assign";
import db from "../db.server";
import { stoneSummary } from "../lib/metals";
import { formatCount, plural } from "../lib/numbers";
import { productStoneSummary } from "../lib/stoneAssign";
import { supportLinks } from "../lib/support";
import {
  countProducts,
  countVariants,
  listProducts,
  productGid,
} from "../services/catalog.server";
import { appContext } from "../services/context.server";
import { countReady, stonesByCode } from "../services/setups.server";
import { countProductsWithStones } from "../services/stoneAssign.server";

// One page of products with the stones their variants carry. Its own search
// and page params, so the Products page's are never touched.
async function buildStoneTable({ shop, gql, plan, query }) {
  if (!plan.stones) return null;
  const search = (query.get("stoneSearch") ?? "").slice(0, 100);
  const stones = Object.values(await stonesByCode(shop)).map((stone) => ({
    id: stone.id,
    code: stone.code,
    title: stone.title,
    placement: stone.placement,
    stoneCount: stone.stoneCount,
    weight: stone.weight,
    details: stoneSummary(stone),
  }));
  if (!stones.length)
    return { stones, products: [], next: null, previous: null, search };

  const list = await listProducts({
    gql,
    shop,
    search,
    state: "",
    after: query.get("stoneAfter"),
    before: query.get("stoneBefore"),
    // Ten product cards a page, two to a row
    pageSize: 10,
  });
  const setups = new Map();
  for (const row of await db.variantSetup.findMany({
    where: {
      shop,
      productId: { in: list.products.map((product) => productGid(product.id)) },
    },
    select: { productId: true, setup: true },
  })) {
    if (!setups.has(row.productId)) setups.set(row.productId, []);
    setups.get(row.productId).push(row.setup);
  }
  return {
    stones,
    products: list.products.map(({ id, title, image, variants }) => ({
      id,
      title,
      image,
      variants,
      summary: productStoneSummary(variants, setups.get(productGid(id)) ?? []),
    })),
    next: list.next,
    previous: list.previous,
    search,
  };
}

async function stoneTable(args) {
  try {
    return await buildStoneTable(args);
  } catch (error) {
    console.error("Overview stone table failed", error);
    return {
      stones: [],
      products: [],
      next: null,
      previous: null,
      search: "",
      problem:
        "Your products couldn't be loaded. Refresh the page to try again.",
    };
  }
}

export const loader = async ({ request }) => {
  const { shop, gql, plan } = await appContext(request);
  const query = new URL(request.url).searchParams;
  const [products, statuses, variants, ready, stones, withStones] =
    await Promise.all([
      countProducts(gql),
      db.productStatus.findMany({
        where: { shop: shop.shop },
        select: { variants: true, configured: true },
      }),
      countVariants(gql),
      countReady(shop.shop),
      stoneTable({ shop: shop.shop, gql, plan, query }),
      countProductsWithStones(shop.shop),
    ]);
  const done = statuses.filter((each) => each.configured >= each.variants);
  const partly = statuses.length - done.length;
  const missing = Math.max(0, products - statuses.length);
  return {
    products,
    done: done.length,
    partly,
    missing,
    variants,
    ready,
    stoneTable: stones,
    // Setups can outlive a product, so never count more than the store has
    withStones: Math.min(withStones, products),
    withoutStones: Math.max(0, products - withStones),
    help: supportLinks(
      {
        whatsapp: process.env.SUPPORT_WHATSAPP,
        call: process.env.SUPPORT_CALL_URL,
        email: process.env.SUPPORT_EMAIL || undefined,
      },
      shop.shop,
    ),
  };
};

export default function Overview() {
  const data = useLoaderData();
  const pending = data.partly + data.missing;
  const share = data.variants
    ? Math.min(100, Math.round((data.ready / data.variants) * 100))
    : 0;

  return (
    <s-page heading="Overview">
      <s-section heading="Your store">
        <s-stack gap="base">
          <s-query-container>
            <s-grid
              gridTemplateColumns="@container (inline-size > 560px) 1fr 1fr 1fr, 1fr"
              gap="base"
            >
              <Stat label="Products in your store" value={data.products} />
              <Stat
                label="Set up"
                value={data.done}
                note="Prices follow the metal rate"
              />
              <Stat
                label="Pending"
                value={pending}
                note={
                  pending
                    ? `${formatCount(data.missing)} not set up, ${formatCount(data.partly)} partly`
                    : "Nothing left to set up"
                }
              />
            </s-grid>
          </s-query-container>
          <s-stack gap="small-200">
            <s-text color="subdued">
              {formatCount(data.ready)} of {formatCount(data.variants)} variants
              set up
            </s-text>
            <div
              role="progressbar"
              aria-label="Variants set up"
              aria-valuenow={share}
              aria-valuemin={0}
              aria-valuemax={100}
              style={{
                height: 8,
                borderRadius: 999,
                background: "rgba(255,255,255,0.12)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${share}%`,
                  height: "100%",
                  background: "#87bc25",
                }}
              />
            </div>
          </s-stack>
          <s-stack direction="inline" gap="small-200">
            {data.missing ? (
              <s-button variant="primary" href="/app/products?state=missing">
                Set up {plural(data.missing, "product")}
              </s-button>
            ) : null}
            {data.partly ? (
              <s-button href="/app/products?state=partial">
                Finish {plural(data.partly, "product")}
              </s-button>
            ) : null}
            <s-button href="/app/settings/import">
              Set up in bulk with Excel or CSV
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      {data.stoneTable ? <StoneTable table={data.stoneTable} /> : null}

      {data.help.call || data.help.whatsapp ? (
        <s-section heading="Need help setting up?">
          <s-stack gap="base">
            <s-paragraph>
              Our team can set up your products with you. Book a call, or
              message us on WhatsApp.
            </s-paragraph>
            <s-stack direction="inline" gap="small-200">
              {data.help.call ? (
                <s-button href={data.help.call} target="_blank">
                  Book a setup call
                </s-button>
              ) : null}
              {data.help.whatsapp ? (
                <s-button href={data.help.whatsapp} target="_blank">
                  Message us on WhatsApp
                </s-button>
              ) : null}
            </s-stack>
          </s-stack>
        </s-section>
      ) : null}

      {data.help.email ? (
        <s-section slot="aside" heading="Book a setup call">
          <s-stack gap="base">
            <s-paragraph>
              Our team can set up your metal rates, stones and products with you
              on a call. Email us and we will find a time.
            </s-paragraph>
            <s-button variant="primary" href={data.help.email} target="_blank">
              Email us in Gmail
            </s-button>
            <s-text color="subdued">
              Or write to {data.help.emailAddress} from any email app.
            </s-text>
          </s-stack>
        </s-section>
      ) : null}

      <s-section slot="aside" heading="Stones on products">
        <s-stack gap="small-200">
          <s-stack direction="inline" justifyContent="space-between">
            <s-text>Products with stones</s-text>
            <s-text type="strong">{data.withStones}</s-text>
          </s-stack>
          <s-stack direction="inline" justifyContent="space-between">
            <s-text>Products without stones</s-text>
            <s-text type="strong">{data.withoutStones}</s-text>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="Prices and rates">
        <s-stack gap="small-200">
          <s-paragraph>
            Check metal rates, update prices and manage stones on the dashboard.
          </s-paragraph>
          <s-link href="/app/dashboard">Go to the dashboard</s-link>
        </s-stack>
      </s-section>
    </s-page>
  );
}

function Stat({ label, value, note }) {
  return (
    <s-box padding="base" borderWidth="base" borderRadius="large">
      <s-stack gap="small-100">
        <s-text color="subdued">{label}</s-text>
        <span
          style={{
            fontSize: "1.75rem",
            lineHeight: "2.25rem",
            fontWeight: 600,
            color: "#f4f4f5",
          }}
        >
          {formatCount(value)}
        </span>
        {note ? <s-text color="subdued">{note}</s-text> : null}
      </s-stack>
    </s-box>
  );
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
