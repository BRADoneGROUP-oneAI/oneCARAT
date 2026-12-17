# Metal price editor: design

Date: 2026-12-16
Status: built, tested against a pretend store, not yet run in a real Shopify admin. The user chose Option A and asked for an app matching the features and workflow of "Live Gold Price Editor".

## What this is and why

A public Shopify App Store app for jewellers. Each product variant is given a metal, purity and weight. The app works out the price from the current metal rate plus making charges, stones and tax, and updates Shopify. First test stores: Dishi and Diahart, who already use the app this is modelled on.

### Goals

- Same feature set and page structure as the reference app.
- Prices match the reference app to the rupee for the same inputs (see "Price formula").
- Handles at least 10,000 variants per store, updated every 2 hours.

### Not goals

- Copying the reference app's code, wording, logo or branding. Features and workflow only.
- Cart-time pricing. Product pages and product feeds would show the old price.

### What would make it a failure

- A wrong price reaching a live store. So: never publish from a missing, zero, stale or wildly different rate, and always keep the old price so an update can be undone.
- An automatic update overwriting a rate the merchant typed in. The reference app did this to Dishi on 25 Nov 2026.

## Approaches considered

- **A. Own database plus background worker (chosen by the user).** Fast for big catalogues; makes history, undo, import and warnings simple. Costs: always-on server and database.
- **B. Everything in Shopify metafields.** Cheaper hosting, but every update re-reads the catalogue, and history and undo are awkward.
- **C. Change price in the cart.** Ruled out: product pages and feeds would be wrong.

## Pages

| Page               | What it does                                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard          | Last update status, metal rates per gram (24K, each enabled purity, silver, platinum, palladium), "Update prices", stone price list, count of variants not set up |
| Stone price editor | Title, type, clarity, colour, shape, and weight ranges each with a price per carat                                                                                |
| Products           | Search, status filter, badge for set up / partly / not set up                                                                                                     |
| Product editor     | Variant table; per-variant form; copy one variant's setup to others                                                                                               |
| Settings           | General, Automation, Formula, Import/export, Storefront, History, Plan                                                                                            |

## Rates

- Source: metals.dev `/v1/latest` with `unit=g`. One request serves every store. Cached in the database as a snapshot.
- India stores (INR): IBJA for gold and silver. Others: international spot, converted to the store currency.
- A markup per metal. Defaults for INR: gold 2.3%, silver 13%, platinum 40%, palladium 0%. On 16 Dec 2026 these brought IBJA level with the reference app's rates (gold 12,490 to 12,775; silver 146 to 165) and international spot platinum level with theirs (3,783 to 5,290). This is a one-day comparison, so check it again before launch. Other currencies default to 0%.
- A merchant can lock any metal to a typed rate. Automatic updates skip locked metals.
- Optional floor per metal ("stop loss"): the higher of the floor and the live rate is used.
- From 1 Jan 2027 IBJA and MCX need a paid metals.dev plan. If the Indian rate is missing the update stops and says so; it must not silently fall back to spot, which is about 14% lower.
- Safety stops for automatic updates:
  - A rate moved more than 10% since the last update: prices wait until a person confirms.
  - A rate is missing or older than 24 hours: nothing changes, and the next run tries again.
- A purity switched on later follows the store's saved 24K rate.

## Price formula

```
metal    = rate per gram for the purity x metal weight
wastage  = metal x wastage %
making   = making per gram x metal weight + fixed making charge
stones   = typed price, or sum of (carats x price per carat for the matching range)
subtotal = metal + wastage + making + stones
shipping = subtotal x shipping %
markup   = (subtotal + shipping + misc) x markup %
tax      = everything above x tax %
price    = total, rounded to the configured decimals
```

- Discounts apply to making charges and diamonds. When there is a discount, compare-at price is the total before discounts.
- Without a discount, compare-at price is price x (1 + compare-at margin %), if a margin is set.
- If the bottom selling price is enabled and higher than the result, it is used.
- Making charge can be per gram or a % of the metal value. Shipping can be a % or a fixed amount. Markup can apply to everything before tax, to metal only, or to metal, wastage and making.
- A variant can have more than one metal, each with its own purity and weight.
- Stone weight is carats for one stone, multiplied by the count. A stone exactly on a boundary uses the lower range.
- The order in which shipping and markup are applied is our choice: the reference app's docs do not say, and neither test store uses them.

Worked examples taken from the two live stores, used as tests:

| Example                                                      | Expected                  |
| ------------------------------------------------------------ | ------------------------- |
| 14K 2.75 g at 7,500, making 25,485                           | 47,493                    |
| 18K 5.23 g at 9,600, making 55,536                           | 108,916                   |
| 9K 4.38 g at 4,791, making 10,000/g, diamonds 33,728         | 101,468                   |
| 14K 1.73 g at 7,500, making 29,279, diamonds 10,800 less 10% | 53,533, compare-at 54,646 |

Dishi's fourth product also has an 87% making-charge discount that the reference app does not apply to fixed making charges. Ours applies a making discount to both kinds and shows it in the form, so Dishi must review those values before switching or prices will drop.

## Data

- Own database: settings, rate snapshots, stone prices and ranges, variant setup, update history, and the old and new price of every changed variant (for undo). Last 50 updates kept per store, with undo for the last 10.
- In Shopify: the finished breakup on each variant and the current rates for the price bar, both app-owned metafields, so the theme blocks need no calls to our server.
- Everything is keyed by shop. No customer or order data is read or stored.

## Updating prices

- A worker checks every minute for stores that are due, takes a lock per store, fetches the rate once, works out all prices, and sends only the ones that changed, one call per product.
- Undo puts automatic updates on hold, so the next run does not redo what was just undone.
- Excel files use our own headings and also accept headings in the reference app's style.
- Permission needed: `write_products` only, same as the reference app.
- The starter template's `product-price-change` subscription is removed: our own updates would trigger it thousands of times.

## Storefront

Two theme blocks merchants add themselves: price breakup and metal price bar. The reference app makes merchants contact support for the first.

## Plans

Same tiers as the reference app, set up in the Partner Dashboard through Shopify App Pricing: Starter (2,000 variants, manual), Basic (25,000, plus breakup and Excel), Advanced (50,000, plus automatic updates, stone ranges, floors). Prices are the user's decision at launch.

## Left for later

Invoice printing, a setup panel inside Shopify's own product page, custom formula fields, WhatsApp support link.

## Before launch

Final app name, paid metals.dev plan, hosting with Postgres (development uses SQLite), real app URL, App Store listing.
