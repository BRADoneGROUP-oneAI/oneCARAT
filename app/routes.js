import { index, route } from "@react-router/dev/routes";

export default [
  route("webhooks/app/scopes_update", "routes/webhooks.app.scopes_update.jsx", {
    id: "routes/webhooks.app.scopes_update",
  }),
  route("webhooks/app/uninstalled", "routes/webhooks.app.uninstalled.jsx", {
    id: "routes/webhooks.app.uninstalled",
  }),
  route("webhooks/products/delete", "routes/webhooks.products.delete.jsx", {
    id: "routes/webhooks.products.delete",
  }),
  route("webhooks/compliance", "routes/webhooks.compliance.jsx", {
    id: "routes/webhooks.compliance",
  }),
  route("auth/login", "routes/auth.login/route.jsx", {
    id: "routes/auth.login",
  }),
  route("auth/*", "routes/auth.$.jsx", { id: "routes/auth.$" }),
  index("routes/_index/route.js", { id: "routes/_index" }),
  route("app", "routes/app.jsx", { id: "routes/app" }, [
    route("products/:id/:variantId", "routes/app.products.$id.$variantId.jsx", {
      id: "routes/app.products.$id.$variantId",
    }),
    route("settings/history", "routes/app.settings.history._index.jsx", {
      id: "routes/app.settings.history._index",
      index: true,
    }),
    route("settings/history/:id", "routes/app.settings.history.$id.jsx", {
      id: "routes/app.settings.history.$id",
    }),
    route("products/:id", "routes/app.products.$id._index.jsx", {
      id: "routes/app.products.$id._index",
      index: true,
    }),
    route("settings/automation", "routes/app.settings.automation.jsx", {
      id: "routes/app.settings.automation",
    }),
    route("settings/storefront", "routes/app.settings.storefront.jsx", {
      id: "routes/app.settings.storefront",
    }),
    route("jobs/:id/download", "routes/app.jobs.$id.download.jsx", {
      id: "routes/app.jobs.$id.download",
    }),
    route("settings/formula", "routes/app.settings.formula.jsx", {
      id: "routes/app.settings.formula",
    }),
    route("settings/general", "routes/app.settings.general.jsx", {
      id: "routes/app.settings.general",
    }),
    route("products", "routes/app.products._index.jsx", {
      id: "routes/app.products._index",
      index: true,
    }),
    route("settings/import", "routes/app.settings.import.jsx", {
      id: "routes/app.settings.import",
    }),
    route("settings", "routes/app.settings._index.jsx", {
      id: "routes/app.settings._index",
      index: true,
    }),
    route("settings/rates", "routes/app.settings.rates.jsx", {
      id: "routes/app.settings.rates",
    }),
    route("settings/plan", "routes/app.settings.plan.jsx", {
      id: "routes/app.settings.plan",
    }),
    route(
      "stones/assign/:productId",
      "routes/app.stones.assign.$productId.jsx",
      {
        id: "routes/app.stones.assign.$productId",
      },
    ),
    route("stones/import", "routes/app.stones.import.jsx", {
      id: "routes/app.stones.import",
    }),
    route("stones/sheet", "routes/app.stones.sheet.jsx", {
      id: "routes/app.stones.sheet",
    }),
    route("stones/:id", "routes/app.stones.$id.jsx", {
      id: "routes/app.stones.$id",
    }),
    route("dashboard", "routes/app.dashboard.jsx", {
      id: "routes/app.dashboard",
    }),
    index("routes/app._index.jsx", { id: "routes/app._index" }),
  ]),
];
