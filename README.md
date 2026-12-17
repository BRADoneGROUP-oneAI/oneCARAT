# Gold price editor

A Shopify app for jewellers. It works out each variant's price from live metal rates, making charges, stones and tax, then updates Shopify. Design notes and the reasons behind them: `docs/superpowers/specs/2026-12-16-metal-price-editor-design.md`.

## Run it

```shell
npm install
shopify app dev
```

Create a `.env` file first with your metals.dev key:

```
METALS_DEV_API_KEY=your key
```

## Check it

```shell
npm test
npm run lint
npm run build
```

The tests use a pretend Shopify store and a throwaway database, so they never touch a real one.

## Where things are

| Folder                    | What is in it                                                  |
| ------------------------- | -------------------------------------------------------------- |
| `app/lib`                 | Price formula, rates and settings. No Shopify or database code |
| `app/services`            | Everything that talks to Shopify, metals.dev or the database   |
| `app/routes`              | Screens and webhooks                                           |
| `extensions/price-blocks` | Price breakup and metal price bar for the online store         |

Price updates run in the background inside the app server, so it has to stay on. Run one copy of the server unless you move to a shared database such as Postgres.

## Settings for the live app

| Name                                                                                                  | What it is                                                                  |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `METALS_DEV_API_KEY`                                                                                  | metals.dev key                                                              |
| `METALS_DEV_MIN_MINUTES`                                                                              | Shortest time between rate requests, 25 by default                          |
| `SHOPIFY_PARTNER_API_ACCESS_TOKEN`, `SHOPIFY_PARTNER_ORG_ID`, `SHOPIFY_APP_GID`, `SHOPIFY_APP_HANDLE` | Turn on plan checks. Until all four are set, every store gets every feature |
