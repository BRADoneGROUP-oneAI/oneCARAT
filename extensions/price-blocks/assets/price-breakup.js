// Shows the breakup for whichever variant the shopper picks, and switches
// between the "Price details" and "Price breakup" tabs.
//
// Themes announce a variant change in different ways, so this watches the
// address bar (?variant=), the theme's own events and the product form in the
// block's own section, and checks again shortly after any change on the page.
(() => {
  if (window.priceBreakupReady) return;
  window.priceBreakupReady = true;

  const fromAddress = () =>
    new URLSearchParams(window.location.search).get("variant");

  // The product form next to the block, not a quick-add form elsewhere.
  const fromForm = (block) => {
    const scope =
      block.closest(".shopify-section, section, product-info, main") ||
      document;
    const inputs = scope.querySelectorAll(
      'form[action*="/cart/add"] [name="id"], variant-selects + * [name="id"]',
    );
    for (const input of inputs) {
      if (block.querySelector(`[data-variant-id="${input.value}"]`))
        return input.value;
    }
    return null;
  };

  const showTab = (block) => {
    const active = block.dataset.active;
    block.querySelectorAll("[data-pb-tab]").forEach((tab) => {
      const on = tab.dataset.pbTab === active;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    });
  };

  let announced = null;

  const refresh = () => {
    document.querySelectorAll("[data-price-breakup]").forEach((block) => {
      showTab(block);
      const candidates = [announced, fromForm(block), fromAddress()];
      const id = candidates.find(
        (value) =>
          value && block.querySelector(`[data-variant-id="${value}"]`),
      );
      if (!id) return;
      block.querySelectorAll("[data-variant-id]").forEach((item) => {
        item.hidden = item.dataset.variantId !== String(id);
      });
    });
  };

  const refreshSoon = () => {
    refresh();
    [60, 300, 800, 1500].forEach((delay) => setTimeout(refresh, delay));
  };

  // Themes that report the new variant in an event.
  const onVariantEvent = (event) => {
    const detail = event.detail || {};
    const variant =
      detail.variant || detail.resource || detail.data?.variant || null;
    if (variant?.id) announced = String(variant.id);
    refreshSoon();
  };
  [
    "variant:change",
    "variant:changed",
    "variant:update",
    "variantChange",
    "on:variant:change",
  ].forEach((name) => document.addEventListener(name, onVariantEvent));

  // Themes that only change the address bar.
  ["pushState", "replaceState"].forEach((method) => {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      announced = fromAddress();
      refreshSoon();
      return result;
    };
  });

  document.addEventListener("click", (event) => {
    const tab = event.target.closest?.("[data-pb-tab]");
    if (!tab) return;
    const block = tab.closest("[data-price-breakup]");
    block.dataset.active = tab.dataset.pbTab;
    showTab(block);
  });

  document.addEventListener("keydown", (event) => {
    const tab = event.target.closest?.("[data-pb-tab]");
    if (!tab || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const block = tab.closest("[data-price-breakup]");
    block.dataset.active =
      block.dataset.active === "details" ? "breakup" : "details";
    showTab(block);
    tab.parentElement
      .querySelector(`[data-pb-tab="${block.dataset.active}"]`)
      ?.focus();
  });

  document.addEventListener("change", () => {
    announced = null;
    refreshSoon();
  });
  document.addEventListener("shopify:section:load", refreshSoon);
  window.addEventListener("popstate", refreshSoon);
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", refresh);
  else refresh();
})();
