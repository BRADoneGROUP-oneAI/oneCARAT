import db from "../db.server.js";
import { withPurities } from "../lib/rates.js";
import { defaultSettings, normalizeSettings } from "../lib/settings.js";

const SHOP_INFO = `#graphql
  query ShopInfo {
    shop {
      id
      name
      currencyCode
      ianaTimezone
    }
  }`;

function hydrate(row) {
  if (!row) return null;
  const settings = normalizeSettings(row.settings, row.currency);
  const saved = row.currentRates ?? {};
  return {
    ...row,
    settings,
    // Works out any purity switched on since the last update from the saved
    // 24K rate, so it lines up with the others
    currentRates: { ...withPurities(saved, settings), ...saved },
  };
}

export async function findShop(shop) {
  return hydrate(await db.shop.findUnique({ where: { shop } }));
}

// Loads the store's record, creating it on first use or after a reinstall.
export async function loadShop({ shop, gql }) {
  const row = await db.shop.findUnique({ where: { shop } });
  if (row && !row.uninstalledAt) return hydrate(row);

  const info = (await gql(SHOP_INFO)).shop;
  const details = {
    shopGid: info.id,
    name: info.name,
    currency: info.currencyCode,
    timezone: info.ianaTimezone,
  };
  return hydrate(
    await db.shop.upsert({
      where: { shop },
      create: {
        shop,
        ...details,
        settings: defaultSettings(info.currencyCode),
        currentRates: {},
      },
      update: { ...details, uninstalledAt: null, autoEnabled: false },
    }),
  );
}

// Returns the new currency if the store changed it since the last check. Old
// rates mean nothing in a new currency, so they are cleared.
export async function checkCurrency({ shop, gql }) {
  const info = (await gql(SHOP_INFO)).shop;
  if (info.currencyCode === shop.currency) return null;
  const fresh = defaultSettings(info.currencyCode);
  await db.shop.update({
    where: { shop: shop.shop },
    data: {
      currency: info.currencyCode,
      currentRates: {},
      ratesUpdatedAt: null,
      settings: {
        ...shop.settings,
        sources: fresh.sources,
        markups: fresh.markups,
        floors: fresh.floors,
        metalDecimals: fresh.metalDecimals,
        priceStep: fresh.priceStep,
        lockedRates: {},
      },
    },
  });
  return info.currencyCode;
}

export async function saveSettings(shop, changes) {
  const settings = normalizeSettings(
    { ...shop.settings, ...changes },
    shop.currency,
  );
  await db.shop.update({ where: { shop: shop.shop }, data: { settings } });
  return settings;
}

export async function deleteShopData(shop) {
  await db.$transaction([
    db.job.deleteMany({ where: { shop } }),
    db.priceChange.deleteMany({ where: { shop } }),
    db.variantSetup.deleteMany({ where: { shop } }),
    db.productStatus.deleteMany({ where: { shop } }),
    db.stone.deleteMany({ where: { shop } }),
    db.sizeRule.deleteMany({ where: { shop } }),
    db.shop.deleteMany({ where: { shop } }),
    db.session.deleteMany({ where: { shop } }),
  ]);
}

export function formatDate(date, timezone) {
  if (!date) return null;
  const options = { dateStyle: "medium", timeStyle: "short" };
  try {
    return new Intl.DateTimeFormat("en-IN", {
      ...options,
      timeZone: timezone,
    }).format(new Date(date));
  } catch {
    return new Intl.DateTimeFormat("en-IN", {
      ...options,
      timeZone: "UTC",
    }).format(new Date(date));
  }
}
