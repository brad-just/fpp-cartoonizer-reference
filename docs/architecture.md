# Architecture

How the pieces of FPP Cartoonizer fit together. The diagrams are
[Mermaid](https://mermaid.js.org/), which GitHub renders in the browser.

> This describes the code as published. The service is no longer running; see
> the [README](../README.md).

Contents: [System overview](#system-overview) ·
[Components](#components) · [Cartoon generation](#cartoon-generation) ·
[Product mockups](#product-mockups) · [Checkout and orders](#checkout-and-orders) ·
[Identity and accounts](#identity-and-accounts) · [Data stores](#data-stores) ·
[Infrastructure](#infrastructure) · [Security controls](#security-controls) ·
[Design notes](#design-notes-and-trade-offs)

## System overview

```mermaid
flowchart LR
  subgraph clients["Clients"]
    web["Web app<br/>Expo web, React Native Web"]
    mobile["Mobile app<br/>Expo, iOS and Android"]
  end

  subgraph azure["Azure"]
    swa["Static Web App<br/>hosts the web build"]
    api["API function app<br/>HTTP routes, queue workers"]
    mockfn["Mockup function app<br/>queue trigger only, sharp renderer"]
    queues[("Storage queues")]
    blobs[("Blob Storage<br/>uploads, cartoons, mockups")]
    cosmos[("Cosmos DB<br/>18 containers")]
    kv["Key Vault<br/>secrets"]
    appi["Application Insights"]
  end

  subgraph ext["External services"]
    entra["Microsoft Entra External ID<br/>user sign-in"]
    openai["OpenAI<br/>image edit and moderation"]
    vision["Azure AI Vision<br/>brand detection"]
    stripe["Stripe<br/>card payments"]
    printful["Printful<br/>print on demand"]
    shippo["Shippo<br/>tracking, return labels"]
    expo["Expo push service"]
  end

  web --> swa
  web -->|"REST + bearer token"| api
  mobile -->|"REST + bearer token"| api
  mobile -. "sign in" .-> entra
  web -. "sign in" .-> entra
  api -. "verify user token" .-> entra

  api --> cosmos
  api --> blobs
  api --> queues
  queues --> api
  queues --> mockfn
  mockfn --> blobs
  mockfn --> cosmos
  api -.-> kv
  api -.-> appi

  api --> openai
  api --> vision
  api --> stripe
  api --> printful
  api --> shippo
  api --> expo

  stripe -->|"webhook"| api
  printful -->|"webhook"| api
  shippo -->|"webhook"| api
```

Clients only ever talk to the API function app (and Entra for sign-in). Every
vendor call is made server side, so no vendor key reaches a client. The only
values built into the clients are public ones, such as the Stripe publishable
key.

## Components

| Component | Path | Role |
| --- | --- | --- |
| Web app | `apps/web` | Expo Router app exported as a static site. Pet upload, gallery, store, cart, checkout, articles, FAQ, legal pages. |
| Mobile app | `apps/mobile` | Expo Router app (React Native) with the same flows plus push notifications and native Stripe payment sheet. |
| API | `services/functions` | Azure Functions v4, TypeScript. About 50 HTTP routes, four queue workers, and two timers that are disabled in the entry point. |
| Mockup renderer | `services/mockups` | Separate function app with no HTTP surface except a warm-up route. Renders product previews with `sharp`. |
| Shared library | `services/common` | Cosmos access, catalog, mockup batch documents, blob SAS helpers, shared types. Published as `@petapp/common`. |
| API contract | `packages/api-contract` | OpenAPI description of the main routes. |
| Infrastructure | `infra` | Bicep modules and per-environment parameter files. |

### API route groups

| Group | Routes | Notes |
| --- | --- | --- |
| Auth | `auth/guest/init`, `auth/refresh` | Free guest sessions with rotating tokens. |
| Account | `me`, `me/accounts`, `me/accounts/attach` | A signed-in user can attach guest accounts to their identity. |
| Pets and images | `pets`, `pets/list`, `pets/{id}`, `uploads/sas`, `images`, `gallery/{petId?}` | Uploads go straight to blob storage through a short-lived SAS URL. |
| Cartoons | `pets/{petId}/assets/cartoonize`, `jobs/{id}`, `assets` delete | Enqueue a job, poll its status. |
| Mockups and store | `mockups`, `mockups/{batchId}`, `store/mockups`, `store/pets/{petId}/mockups`, `store/mockups/queue` | Product previews per cartoon. |
| Catalog and cart | `shop/catalog`, `cart`, `cart/items`, `cart/items/{id}` | Prices always come from the catalog. |
| Checkout | `checkout/draft`, `checkout/draft/cancel`, `checkout/payment-intent` | Draft order first, then payment. |
| Orders | `orders`, `orders/{id}`, `orders/{id}/cancel`, `orders/{id}/returns`, `returns/uploads/sas` | Create, list, cancel, return. |
| Webhooks | `webhooks/stripe`, `webhooks/printful`, `webhooks/shippo` | Each is authenticated; see [Security controls](#security-controls). |
| Content | `articles`, `comments*`, `legal/*`, `session/cookies*`, `email-list`, `share`, `settings/support`, `healthz` | Mostly read-only content. |

## Cartoon generation

The slow, costly step runs on a queue so the HTTP request returns at once.

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant API as API function
  participant DB as Cosmos DB
  participant B as Blob Storage
  participant Q as cartoonize queue
  participant W as Cartoonize worker
  participant V as Azure AI Vision
  participant O as OpenAI

  C->>API: POST uploads/sas
  API-->>C: SAS URL under uploads/{account}/...
  C->>B: PUT photo
  C->>API: POST pets/{petId}/assets/cartoonize
  API->>API: check blob ownership, then daily limits
  API->>DB: create job (queued)
  API->>Q: enqueue job
  API-->>C: 202 job id
  Q->>W: dequeue
  W->>B: read source photo
  W->>V: brand detection on source
  W->>O: moderation on caller text (name, species, style, extra prompt)
  W->>O: images.edit with the server-built prompt
  W->>V: brand detection on output
  W->>O: moderation on output image
  W->>B: write {petId}/{jobId}.png
  W->>DB: save pet asset, mark job done
  W->>Q: enqueue store-mockup-init
  loop until done
    C->>API: GET jobs/{id}
    API-->>C: status
  end
```

- The base prompt is always built on the server. A client can add a short
  extra prompt, a pet name, a species and a style hint, each length-capped and
  moderated.
- A job that trips moderation or brand detection ends as `moderated` and is
  logged in `moderationLogs`. Messages that keep failing move to Azure's
  `cartoonize-poison` queue; the logger for it (`poisonLogger.ts`) is not
  registered in the entry point.
- Limits per account, per IP and in total protect the OpenAI bill; see
  [Security controls](#security-controls).

## Product mockups

Previews of a cartoon on a shirt, poster, print or sticker. Printful's mockup API is slow and
rate limited, so the app never waits on it (the original notes are in
[`architecture/async_printful_store.md`](../architecture/async_printful_store.md)).

```mermaid
flowchart TD
  start["POST mockups<br/>or store-mockup-init message"] --> batch["Create or reuse a mockup batch<br/>in Cosmos, one variant per product"]
  batch --> cached{"Variant already<br/>rendered?"}
  cached -- yes --> reuse["Reuse stored image"]
  cached -- no --> split{"Catalog says<br/>renderer?"}
  split -- local --> lq[("local-mockups queue")]
  split -- printful --> pq[("printful-mockups queue")]
  lq --> lw["Mockup function app<br/>sharp: mask, shade, overlay"]
  pq --> pw["API worker<br/>rate limiter, retry, backoff"]
  pw --> pf["Printful mockup task"]
  pf --> poll["Poller reads the finished task<br/>(import disabled in this snapshot)"]
  lw --> store["Save images to blob storage"]
  poll --> store
  store --> done["Update the variant in the batch"]
  done --> nq[("mockup-ready-notifications queue")]
  nq --> push["Expo push to the device"]
  reuse --> resp["Client polls GET mockups/batchId"]
  done --> resp
```

- Local rendering (`services/mockups`) covers t-shirt, framed print and sticker
  presets. It runs on a consumption plan that scales to zero, with a 10 minute
  timeout and one message at a time.
- The Printful path paces its calls (default 600 ms apart) and backs off on 429
  and 5xx responses. The module that reads finished Printful tasks
  (`mockupsPoller.ts`) is commented out of `services/functions/src/index.ts`, so
  in this snapshot the local renderer is the path that completes end to end.
- The renderer app deliberately has no API routes, to keep it off the public
  attack surface.

## Checkout and orders

Payment is always tied to a draft order that already carries Printful's real
shipping and tax. The cart is locked to the draft while it waits for payment.

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant API as API function
  participant DB as Cosmos DB
  participant P as Printful
  participant S as Stripe

  C->>API: POST cart/items
  API->>DB: price and print config from the catalog, never the caller
  C->>API: POST checkout/draft (shipping address)
  API->>API: every design file must be in our storage and owned by the caller
  API->>P: create order, confirm=false
  P-->>API: costs: shipping and tax
  API->>DB: order status payment_pending, cart locked to it
  API-->>C: draft order and totals
  C->>API: POST checkout/payment-intent
  API->>S: create PaymentIntent, manual capture, metadata.accountId
  API-->>C: client secret
  C->>S: confirm card (Stripe SDK)
  C->>API: POST orders (paymentIntentId, orderId)
  API->>API: draft is pending, cart lock matches, intent belongs to caller, amount covers total
  API->>S: capture the draft total
  opt production with auto confirm on
    API->>P: confirm order for fulfillment
  end
  API->>DB: order paid or submitted, clear cart
  API-->>C: order
  P-->>API: webhook order and package updates
  API->>DB: status, shipments, tracking
  S-->>API: webhook payment and refund events
```

Order status as the code uses it (returns are tracked on the order, not as a
status):

```mermaid
stateDiagram-v2
  [*] --> payment_pending: checkout draft
  payment_pending --> canceled: draft cancel
  payment_pending --> paid: card captured
  payment_pending --> submitted: captured and confirmed
  paid --> submitted: Printful pending
  submitted --> in_fulfillment
  in_fulfillment --> shipped
  paid --> canceled: user cancel and refund
  submitted --> canceled: user cancel and refund
  shipped --> delivered
```

- A Printful update can move an unpaid draft to `created`; payment still
  accepts it.
- Canceling an order cancels it at Printful first, and only then refunds. A
  failed refund is recorded and retried on the next cancel call.
- Return labels (Shippo) are bought only after the order is paid, delivered,
  inside the 30 day window, and has unreturned quantity.

## Identity and accounts

```mermaid
flowchart TD
  start["Bearer token on a request"] --> user{"Valid Entra<br/>External ID token?"}
  user -- yes --> u["User identity<br/>userId from the sub claim"]
  user -- no --> guest{"Valid guest<br/>access token?"}
  guest -- yes --> g["Guest identity<br/>accountId from the sub claim"]
  guest -- no --> deny["401"]
  u --> map["accounts document:<br/>the user's account ids"]
  map --> acct["Handlers act on one account,<br/>or on all of them for reads"]
  g --> acct
```

- **Guests.** `auth/guest/init` mints an access token (15 minutes by default) and
  a refresh token (30 day sliding, 120 day absolute), signed with a key pair
  from `scripts/generate-guest-jwks.mjs`. Refresh tokens rotate in a token
  family. Guests can shop and check out without signing up.
- **Users.** Entra External ID issues the token; the API checks it with `jose`.
  `me/accounts/attach` links a guest account to the user so earlier pets and
  orders follow them.
- **Data scoping.** Almost every document carries an `accountId`, which is also
  the Cosmos partition key for carts and orders.

## Data stores

### Cosmos DB containers

| Container | Holds |
| --- | --- |
| `accounts`, `sessions` | Accounts per user, guest refresh-token families |
| `pets`, `petAssets` | Pets, and every generated cartoon with its mockup state |
| `jobs`, `moderationLogs` | Cartoonize jobs, moderation outcomes |
| `mockupBatches` | Per-asset mockup batches and per-variant render state |
| `catalog` | Products, variants, prices, Printful and local-render config |
| `carts` | One cart per account, with its draft lock and payment intent |
| `orders` | Orders, shipments, returns, refunds, timeline |
| `legalDocuments`, `accountLegal` | Terms versions and who accepted them |
| `comments`, `articles`, `emailList`, `shareLinks`, `settings` | Content, sign-ups, share links, business settings |
| `rateLimits` | Usage counters that expire on their own (`ttl`) |

### Blob containers

`pet-images` (uploads, under `uploads/{accountId}/`), `pet-assets` (cartoons,
under `{petId}/`), `pet-returns` (return photos, under `{accountId}/`),
`mockups` (rendered previews), `comment-images`, `article-images`. The Bicep
template creates `pet-images`, `pet-assets`, `comment-images` and
`article-images`; the mockup code creates `mockups` on first use, and
`pet-returns` is only a configured name in the template. Reads go through
short-lived SAS URLs that the API signs after checking ownership.

### Storage queues

The template only creates `cartoonize`; the others are created by the code on
first use.

| Queue | Producer | Consumer |
| --- | --- | --- |
| `cartoonize` | cartoonize route | cartoonize worker |
| `store-mockup-init` | cartoonize worker, store route | store mockup worker |
| `printful-mockups` | mockups route | Printful mockup worker |
| `local-mockups` | mockups route | mockup function app |
| `mockup-ready-notifications` | mockup completion | notify worker (Expo push) |

## Infrastructure

`infra/main.bicep` composes these modules; `infra/env/*.bicepparam` set dev, test
and prod.

```mermaid
flowchart LR
  subgraph rg["Resource group per environment"]
    subgraph net["Virtual network"]
      fn["Function app<br/>API"]
      fn2["Function app<br/>mockups"]
      pe["Private endpoints"]
    end
    st["Storage account<br/>blobs and queues"]
    cs["Cosmos DB account"]
    kv2["Key Vault<br/>RBAC for the function identity"]
    ai["Application Insights"]
    sw["Static Web App"]
  end
  fn --> pe
  fn2 --> pe
  pe --> st
  pe --> cs
  fn -. "secret references" .-> kv2
  fn -.-> ai
  fn2 -.-> ai
```

| Module | Creates |
| --- | --- |
| `storage.bicep` | Storage account, blob containers, queues |
| `cosmos.bicep` | Account, database, the containers above |
| `functionapp.bicep`, `functionapp-mockups.bicep` | Plans (consumption by default), function apps, app settings with Key Vault references |
| `keyvault.bicep`, `kv-rbac.bicep` | Vault and the role the function identity needs to read secrets |
| `privatelink.bicep` | Private endpoints and DNS for storage and Cosmos |
| `staticwebapp.bicep` | Static Web App for the web build |
| `appi.bicep` | Application Insights |

Deployment was driven by GitHub Actions workflows triggered by release tags
(`.github/workflows`). Actions is switched off on the published copy, so they are
examples only. Values such as tenant ids, store ids and domains in the config
files are placeholders.

## Security controls

These were added in a review before publication and are covered by tests in
`services/functions/tests`.

| Risk | Control | Where |
| --- | --- | --- |
| Paying without shipping or tax | Payment needs a pending draft order the cart is locked to; the captured amount is the draft total | `ordersCreate.ts`, `checkoutDraft.ts` |
| Client confirming real fulfillment | No client flag; only production with auto confirm configured on the server | `ordersCreate.ts` |
| Unlimited OpenAI spend | Per account, per IP and total daily caps; guest token cap per IP. Fails closed if the counter store is down | `util/rateLimit.ts` |
| Prompt abuse | Base prompt built on the server; every caller string capped and moderated | `workerCartoonize.ts` |
| Unauthenticated webhooks | Printful and Shippo refuse calls unless a token or secret is configured and matches (constant time); Stripe verifies signatures | `util/webhookAuth.ts`, `webhooksStripe.ts` |
| Reading other accounts' files | Source images, return attachments and cart designs must be under the caller's prefix or be one of their saved assets | `util/blobAccess.ts`, `ordersShared.ts` |
| Server fetching caller URLs | Cart design images must be in our own storage | `ordersShared.ts` |
| Using another account's payment | A payment intent must carry the caller's account id | `checkoutPaymentIntent.ts`, `ordersCreate.ts` |
| Caller-chosen price or product | Price, variant and print files come from the catalog | `cartItemsPost.ts` |
| Return-label abuse | Eligibility checked before buying a label, plus a per-order cap | `util/returnEligibility.ts`, `ordersReturn.ts` |

## Design notes and trade-offs

- **Queues over request time.** Cartoon and mockup work is slow and rate
  limited, so the API answers quickly and clients poll or get a push.
- **Payment capture is manual.** A card is authorized first, then captured only
  after the order checks pass, so a failed fulfillment step can release the hold.
- **One function app per risk profile.** CPU heavy rendering lives in its own app
  with no public routes, so it cannot be hit by API abuse and can scale to zero.
- **Shared code as a workspace package.** `@petapp/common` keeps Cosmos and blob
  access in one place for both function apps.
- **Guest first.** Visitors can try the product before signing up; accounts merge
  later.

### Known limitations

- Printful VAT is not added to the draft total.
- The return "delivered" check accepts any Shippo tracking date, including one
  that is still in transit.
- A catalog variant with no Printful mapping can be added to a cart but fails at
  checkout.
- The Printful mockup poller and the Printful order sync timer are present but
  not registered in the entry point.
- The mobile TypeScript check reports type errors; the app builds and its tests
  pass.
- Dependencies are as they were when the project stopped; run `npm audit` before
  reusing any of it.
