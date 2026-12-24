import db from "../db.server.js";

const PAGE_SIZE = 25;

const PRODUCT_LIST = `#graphql
  query ProductList($first: Int, $last: Int, $after: String, $before: String, $query: String) {
    products(first: $first, last: $last, after: $after, before: $before, query: $query, sortKey: TITLE) {
      nodes {
        id
        title
        status
        featuredMedia {
          preview {
            image {
              url(transform: { maxWidth: 80, maxHeight: 80 })
            }
          }
        }
        variantsCount {
          count
        }
      }
      pageInfo {
        hasNextPage
        hasPreviousPage
        startCursor
        endCursor
      }
    }
  }`;

const PRODUCTS_BY_ID = `#graphql
  query ProductsById($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        title
        status
        featuredMedia {
          preview {
            image {
              url(transform: { maxWidth: 80, maxHeight: 80 })
            }
          }
        }
        variantsCount {
          count
        }
      }
    }
  }`;

const PRODUCT_VARIANTS = `#graphql
  query ProductVariants($id: ID!, $after: String) {
    product(id: $id) {
      id
      title
      status
      onlineStorePreviewUrl
      variantsCount {
        count
      }
      options {
        name
      }
      variants(first: 100, after: $after) {
        nodes {
          id
          title
          sku
          price
          compareAtPrice
          selectedOptions {
            name
            value
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }`;

const VARIANT_TOTAL = `#graphql
  query VariantTotal {
    productVariantsCount(limit: null) {
      count
      precision
    }
  }`;

export const productGid = (id) => `gid://shopify/Product/${id}`;
export const variantGid = (id) => `gid://shopify/ProductVariant/${id}`;
export const idNumber = (gid) => gid.split("/").pop();

const PRODUCT_TOTAL = `#graphql
  query ProductTotal {
    productsCount(limit: null) {
      count
    }
  }`;

export async function countProducts(gql) {
  return (await gql(PRODUCT_TOTAL)).productsCount?.count ?? 0;
}

export async function countVariants(gql) {
  return (await gql(VARIANT_TOTAL)).productVariantsCount?.count ?? 0;
}

// Turns what a merchant types into a safe Shopify search.
export function searchQuery(text) {
  const words = String(text ?? "")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^-+/, ""))
    .filter(Boolean);
  return words.length ? words.map((word) => `${word}*`).join(" ") : null;
}

async function withStatus(shop, products) {
  const statuses = new Map(
    (
      await db.productStatus.findMany({
        where: {
          shop,
          productId: { in: products.map((product) => product.id) },
        },
      })
    ).map((row) => [row.productId, row]),
  );
  return products.map((product) => {
    const variants = product.variantsCount?.count ?? 0;
    const configured = statuses.get(product.id)?.configured ?? 0;
    return {
      id: idNumber(product.id),
      title: product.title,
      status: product.status,
      image: product.featuredMedia?.preview?.image?.url ?? null,
      variants,
      configured,
      state: !configured
        ? "missing"
        : configured < variants
          ? "partial"
          : "ready",
    };
  });
}

// One page of products. `state` is "", "ready", "partial" or "missing".
export async function listProducts({
  gql,
  shop,
  search,
  state,
  after,
  before,
  page = 1,
  pageSize = PAGE_SIZE,
}) {
  // Set-up products are known to us, so read them from our own records.
  if (state === "ready" || state === "partial") {
    const rows = await db.productStatus.findMany({
      where: {
        shop,
        // Postgres matches case exactly unless told otherwise.
        ...(search ? { title: { contains: search, mode: "insensitive" } } : {}),
        configured:
          state === "ready"
            ? { gte: db.productStatus.fields.variants }
            : { lt: db.productStatus.fields.variants },
      },
      orderBy: { title: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
    });
    const ids = rows.slice(0, pageSize).map((row) => row.productId);
    const nodes = ids.length ? (await gql(PRODUCTS_BY_ID, { ids })).nodes : [];
    return {
      products: await withStatus(
        shop,
        nodes.filter((node) => node?.id),
      ),
      next: rows.length > pageSize ? { page: page + 1 } : null,
      previous: page > 1 ? { page: page - 1 } : null,
    };
  }

  const query = searchQuery(search);

  if (state === "missing") {
    const found = [];
    let cursor = after ?? null;
    let more = true;
    // Skips set-up products, but never reads more than 10 pages at once.
    for (
      let reads = 0;
      more && found.length < pageSize && reads < 10;
      reads += 1
    ) {
      const { products } = await gql(PRODUCT_LIST, {
        first: 50,
        after: cursor,
        query,
      });
      const rows = await withStatus(shop, products.nodes);
      found.push(...rows.filter((product) => product.state === "missing"));
      cursor = products.pageInfo.endCursor;
      more = products.pageInfo.hasNextPage;
    }
    return {
      products: found,
      next: more ? { after: cursor } : null,
      previous: null,
    };
  }

  const { products } = await gql(PRODUCT_LIST, {
    ...(before
      ? { last: pageSize, before }
      : { first: pageSize, after: after ?? null }),
    query,
  });
  const { pageInfo } = products;
  return {
    products: await withStatus(shop, products.nodes),
    next: pageInfo.hasNextPage ? { after: pageInfo.endCursor } : null,
    previous: pageInfo.hasPreviousPage
      ? { before: pageInfo.startCursor }
      : null,
  };
}

// A product with every variant and its saved details, or null.
export async function getProduct({ gql, shop, id }) {
  if (!/^\d+$/.test(id ?? "")) return null;
  const variants = [];
  let product = null;
  let after = null;
  do {
    const data = await gql(PRODUCT_VARIANTS, { id: productGid(id), after });
    if (!data.product) return null;
    product = data.product;
    variants.push(...product.variants.nodes);
    after = product.variants.pageInfo.hasNextPage
      ? product.variants.pageInfo.endCursor
      : null;
  } while (after);

  const saved = new Map(
    (
      await db.variantSetup.findMany({ where: { shop, productId: product.id } })
    ).map((row) => [row.variantId, row]),
  );
  return {
    id: product.id,
    title: product.title,
    status: product.status,
    options: (product.options ?? []).map((option) => option.name),
    previewUrl: product.onlineStorePreviewUrl ?? null,
    variants: variants.map((variant) => ({
      id: variant.id,
      title: variant.title === "Default Title" ? product.title : variant.title,
      sku: variant.sku ?? "",
      price: Number(variant.price),
      compareAtPrice:
        variant.compareAtPrice === null ? null : Number(variant.compareAtPrice),
      selectedOptions: variant.selectedOptions ?? [],
      setup: saved.get(variant.id)?.setup ?? null,
      ready: Boolean(saved.get(variant.id)?.ready),
    })),
  };
}
