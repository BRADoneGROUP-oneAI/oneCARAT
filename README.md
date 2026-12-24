# BRAD NEXTGEN Live Gold Rates

A Shopify app for jewellers. It works out each variant's price from live metal rates, making charges, stones and tax, then updates Shopify. Design notes and the reasons behind them: `docs/superpowers/specs/2026-12-16-metal-price-editor-design.md`.

## Run it

```shell
npm install
shopify app dev
```

Copy `.env.example` to `.env` first and fill in your app secret, metals.dev key and the two Supabase connection strings (`DATABASE_URL` and `DIRECT_URL`). Create the tables once with `npx prisma migrate deploy`:

```
METALS_DEV_API_KEY=your key
```

## Railway deployment

Connect `bradnextgen.bradonegroup.com` under the service's Settings → Networking → Custom Domain, target port 3000, and add the DNS records Railway provides.

The database is Supabase Postgres, so no Railway volume is needed and deploys keep all data. Use one replica and disable server sleeping so background price updates can run.

Set these service variables in Railway:

```dotenv
NODE_ENV=production
PORT=3000
DATABASE_URL=Supabase transaction pooler URL (port 6543, ?pgbouncer=true)
DIRECT_URL=Supabase session pooler or direct URL (port 5432)
SHOPIFY_API_KEY=aac45b45a9dbd69ebe85d2738aab6da8
SHOPIFY_API_SECRET=your app client secret
SHOPIFY_APP_URL=https://bradnextgen.bradonegroup.com
SCOPES=write_products
METALS_DEV_API_KEY=your metals.dev API key
METALS_DEV_MIN_MINUTES=25
```

Deploy using the included Dockerfile and its default start command (`npm run docker-start`), which applies database migrations before starting the server.

The app URL and OAuth callback are configured in `shopify.app.toml`. Run `shopify app deploy` to publish that configuration and the theme extension to Shopify; pushing to GitHub deploys the server through Railway's GitHub integration but does not publish Shopify configuration.

The four optional Partner API variables listed below enable paid-plan checks only when all four are set. `SHOP_CUSTOM_DOMAIN` is optional and refers to a merchant's custom shop domain, not the app hostname.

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

| Name                                                                                                  | What it is                                                                                             |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `METALS_DEV_API_KEY`                                                                                  | metals.dev key                                                                                         |
| `METALS_DEV_MIN_MINUTES`                                                                              | Shortest time between rate requests, 25 by default                                                     |
| `SUPPORT_WHATSAPP`                                                                                    | WhatsApp number with country code for "Message us on WhatsApp" on the Overview. Blank hides the button |
| `SUPPORT_CALL_URL`                                                                                    | Booking page link or phone number for "Book a setup call" on the Overview. Blank hides the button      |
| `SUPPORT_EMAIL`                                                                                       | Email address for the "Book a setup call" card on the Overview's right side. Blank uses connect@bradonegroup.com |
| `SHOPIFY_PARTNER_API_ACCESS_TOKEN`, `SHOPIFY_PARTNER_ORG_ID`, `SHOPIFY_APP_GID`, `SHOPIFY_APP_HANDLE` | Turn on plan checks. Until all four are set, every store gets every feature                            |
