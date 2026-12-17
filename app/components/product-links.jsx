// Works with a full Shopify ID ("gid://shopify/Product/1") or just the number.
const idNumber = (id) => String(id).split("/").pop();

// "Preview on store" and "Open in Shopify admin" buttons for the page header.
// With a variant, the store opens with that variant chosen.
export function ProductLinks({ productId, variantId, previewUrl }) {
  let store = null;
  if (previewUrl) {
    const url = new URL(previewUrl);
    if (variantId) url.searchParams.set("variant", idNumber(variantId));
    store = url.toString();
  }
  const admin = `shopify://admin/products/${idNumber(productId)}${
    variantId ? `/variants/${idNumber(variantId)}` : ""
  }`;
  return (
    <>
      {store ? (
        <s-button
          slot="secondary-actions"
          icon="view"
          href={store}
          target="_blank"
        >
          Preview on store
        </s-button>
      ) : null}
      <s-button
        slot="secondary-actions"
        icon="product"
        href={admin}
        target="_top"
      >
        Open in Shopify admin
      </s-button>
    </>
  );
}
