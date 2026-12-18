// A pretend Shopify store that answers the app's queries from memory.
export function createFakeStore({ currency = "INR", products = [] } = {}) {
  const store = {
    currency,
    products: new Map(),
    variants: new Map(),
    installation: {},
    calls: [],
    refuse: new Map(), // variant ID to error message
    throttleNext: 0,
  };
  for (const product of products) {
    const id = `gid://shopify/Product/${product.id}`;
    const saved = { id, title: product.title, status: "ACTIVE", variants: [] };
    for (const variant of product.variants) {
      const row = {
        id: `gid://shopify/ProductVariant/${variant.id}`,
        title: variant.title ?? "Default Title",
        sku: variant.sku ?? "",
        price: Number(variant.price).toFixed(2),
        compareAtPrice: variant.compareAtPrice ?? null,
        breakup: null,
        options: variant.options ?? {},
        productId: id,
      };
      saved.variants.push(row.id);
      store.variants.set(row.id, row);
    }
    store.products.set(id, saved);
  }

  const variantNode = (row) => ({
    id: row.id,
    title: row.title,
    sku: row.sku,
    price: row.price,
    compareAtPrice: row.compareAtPrice,
    breakup: row.breakup ? { value: JSON.stringify(row.breakup) } : null,
    selectedOptions: Object.entries(row.options).map(([name, value]) => ({
      name,
      value,
    })),
    product: productNode(store.products.get(row.productId)),
  });
  const productNode = (product) => ({
    id: product.id,
    title: product.title,
    status: product.status,
    featuredMedia: null,
    variantsCount: { count: product.variants.length },
    options: [
      ...new Set(
        product.variants.flatMap((id) =>
          Object.keys(store.variants.get(id)?.options ?? {}),
        ),
      ),
    ].map((name) => ({ name })),
  });
  const page = (items, { first, last, after, before }) => {
    let start = after ? items.findIndex((item) => item.id === after) + 1 : 0;
    let end = before
      ? items.findIndex((item) => item.id === before)
      : items.length;
    if (first) end = Math.min(end, start + first);
    if (last) start = Math.max(start, end - last);
    const nodes = items.slice(start, end);
    return {
      nodes,
      pageInfo: {
        hasNextPage: end < items.length,
        hasPreviousPage: start > 0,
        startCursor: nodes[0]?.id ?? null,
        endCursor: nodes.at(-1)?.id ?? null,
      },
    };
  };

  const answers = {
    ShopInfo: () => ({
      shop: {
        id: "gid://shopify/Shop/1",
        name: "Test Jewels",
        currencyCode: store.currency,
        ianaTimezone: "Asia/Kolkata",
      },
    }),
    VariantTotal: () => ({
      productVariantsCount: { count: store.variants.size, precision: "EXACT" },
    }),
    LivePrices: ({ ids }) => ({
      nodes: ids.map((id) =>
        store.variants.has(id) ? variantNode(store.variants.get(id)) : null,
      ),
    }),
    ImportVariants: ({ ids }) => answers.LivePrices({ ids }),
    ProductsById: ({ ids }) => ({
      nodes: ids.map((id) =>
        store.products.has(id) ? productNode(store.products.get(id)) : null,
      ),
    }),
    ProductList: (variables) => {
      const words = (variables.query ?? "")
        .toLowerCase()
        .replaceAll("*", "")
        .split(" ")
        .filter(Boolean);
      const matches = [...store.products.values()]
        .filter((product) =>
          words.every((word) => product.title.toLowerCase().includes(word)),
        )
        .sort((a, b) => a.title.localeCompare(b.title));
      const result = page(matches, variables);
      return { products: { ...result, nodes: result.nodes.map(productNode) } };
    },
    ExportProducts: (variables) => {
      const result = page([...store.products.values()], {
        ...variables,
        first: 25,
      });
      return {
        products: {
          ...result,
          nodes: result.nodes.map((product) => ({
            ...productNode(product),
            variants: page(
              product.variants.map((id) => variantNode(store.variants.get(id))),
              { first: 100 },
            ),
          })),
        },
      };
    },
    MoreVariants: ({ id, after }) => ({
      product: {
        variants: page(
          store.products
            .get(id)
            .variants.map((variant) =>
              variantNode(store.variants.get(variant)),
            ),
          { first: 250, after },
        ),
      },
    }),
    ProductVariants: ({ id, after }) => {
      const product = store.products.get(id);
      return {
        product: product && {
          ...productNode(product),
          variants: page(
            product.variants.map((variant) =>
              variantNode(store.variants.get(variant)),
            ),
            { first: 100, after },
          ),
        },
      };
    },
    UpdateVariantPrices: ({ productId, variants }) => {
      const userErrors = [];
      variants.forEach((input, index) => {
        const row = store.variants.get(input.id);
        const refused = store.refuse.get(input.id);
        if (!row || row.productId !== productId || refused) {
          userErrors.push({
            field: ["variants", String(index), "price"],
            message: refused ?? "Product variant does not exist",
            code: "INVALID",
          });
          return;
        }
        row.price = Number(input.price).toFixed(2);
        if ("compareAtPrice" in input)
          row.compareAtPrice = input.compareAtPrice || null;
        const breakup = input.metafields?.find(
          (field) => field.key === "price_breakup",
        );
        if (breakup) row.breakup = JSON.parse(breakup.value);
      });
      return { productVariantsBulkUpdate: { productVariants: [], userErrors } };
    },
    AppInstallation: () => ({
      currentAppInstallation: { id: "gid://shopify/AppInstallation/1" },
    }),
    DeletePriceBreakups: ({ metafields }) => {
      for (const field of metafields) {
        const row = store.variants.get(field.ownerId);
        if (row) row.breakup = null;
      }
      return { metafieldsDelete: { userErrors: [] } };
    },
    SaveShopRates: ({ metafields }) => {
      for (const field of metafields)
        store.installation[`${field.namespace}.${field.key}`] = JSON.parse(
          field.value,
        );
      return { metafieldsSet: { metafields: [], userErrors: [] } };
    },
  };

  store.admin = {
    async graphql(query, { variables = {} } = {}) {
      const name = /(?:query|mutation)\s+(\w+)/.exec(query)[1];
      store.calls.push({ name, variables });
      if (store.throttleNext > 0) {
        store.throttleNext -= 1;
        throw Object.assign(new Error("Throttled"), {
          body: { errors: { graphQLErrors: [{ message: "Throttled" }] } },
        });
      }
      if (!answers[name])
        throw new Error(`The fake store does not know ${name}`);
      return new Response(JSON.stringify({ data: answers[name](variables) }));
    },
  };
  store.price = (id) =>
    Number(store.variants.get(`gid://shopify/ProductVariant/${id}`).price);
  store.count = (name) =>
    store.calls.filter((call) => call.name === name).length;
  return store;
}
