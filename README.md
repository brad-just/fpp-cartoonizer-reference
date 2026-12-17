# FPP Cartoonizer

Turn a photo of a pet into a cartoon, preview it on merchandise, and order it as
a print, poster, shirt or sticker. This is the full code behind the Furrywise web
and mobile apps: two client apps, a serverless API, an image-rendering worker and
the Azure infrastructure that ran them.

> **Reference only.** This repository is published to show the work. The service
> is no longer running, there are no deployment environments, and the project is
> unmaintained (see [SECURITY.md](SECURITY.md)). Every identifier, key and domain
> in it is a placeholder.

## What it does

1. **Upload a pet photo.** The client uploads straight to blob storage through a
   short-lived signed URL.
2. **Generate a cartoon.** A queue worker checks the photo and the user's text for
   brands and unsafe content, asks OpenAI's image model to redraw the pet, checks
   the result the same way, and saves it to the user's gallery.
3. **Preview products.** Mockups of the cartoon on shirts, posters, prints and
   stickers are rendered in the background, either by Printful or locally with
   `sharp`, and the app is notified when they are ready.
4. **Check out.** A draft order gets real shipping and tax from Printful, the
   card is authorized with Stripe, then captured once the order passes its checks.
5. **Fulfill and track.** Printful prints and ships; Shippo tracks the parcel and
   issues return labels. Webhooks keep the order timeline up to date.

Visitors can do all of this as guests, then sign in later with Microsoft Entra
External ID and keep their pets and orders.

## Architecture at a glance

```mermaid
flowchart LR
  clients["Web and mobile apps<br/>Expo, React Native"] -->|"REST + bearer token"| api["API<br/>Azure Functions"]
  api --> data[("Cosmos DB<br/>Blob Storage")]
  api --> q[("Storage queues")]
  q --> workers["Workers<br/>cartoonize, mockups, notify"]
  q --> render["Mockup renderer<br/>sharp"]
  workers --> data
  render --> data
  workers --> ai["OpenAI<br/>Azure AI Vision"]
  api --> shop["Stripe<br/>Printful<br/>Shippo"]
  shop -->|"webhooks"| api
```

The detailed diagrams (cartoon generation, mockup pipeline, checkout sequence,
order states, identity, data stores, infrastructure) are in
**[docs/architecture.md](docs/architecture.md)**.

## Tech stack

| Area | Technology |
| --- | --- |
| Clients | Expo SDK 54, React Native 0.81, Expo Router, React Query, TypeScript. Web build with React Native Web. |
| Payments | Stripe (`@stripe/stripe-react-native`, `@stripe/react-stripe-js`), manual capture |
| API | Azure Functions v4 (Node 22, TypeScript), HTTP and storage-queue triggers |
| Data | Azure Cosmos DB (NoSQL), Azure Blob Storage and Queues |
| AI | OpenAI image editing and moderation, Azure AI Vision brand detection |
| Fulfillment | Printful (orders, mockups), Shippo (tracking, return labels) |
| Identity | Microsoft Entra External ID for users; signed guest tokens (`jose`) |
| Images | `sharp` for local mockup rendering |
| Infrastructure | Bicep, GitHub Actions workflows (examples), Key Vault, private endpoints, Application Insights |
| Tests | Jest (API, shared code, mockups, mobile) |

## Repository layout

| Path | Contents |
| --- | --- |
| `apps/web` | Web app: pets, gallery, store, cart, checkout, articles, FAQ, legal pages |
| `apps/mobile` | iOS and Android app with push notifications and the native payment sheet |
| `services/functions` | The API: HTTP routes, queue workers, vendor clients, tests |
| `services/mockups` | Separate function app that renders product previews; queue triggers only |
| `services/common` | Shared Cosmos, catalog, mockup and storage code (`@petapp/common`) |
| `packages/api-contract` | OpenAPI description of the main routes |
| `infra` | Bicep modules and per-environment parameter files |
| `architecture` | Design notes: async Printful mockups, trademark and content safety, terms |
| `docs` | [Architecture diagrams](docs/architecture.md) |
| `scripts` | Guest signing-key generator and a deploy helper |

## Things worth reading

- **Queue-first design** for slow, rate-limited work:
  [`workerCartoonize.ts`](services/functions/src/workerCartoonize.ts),
  [`workerMockups.ts`](services/functions/src/workerMockups.ts) and the
  [design note](architecture/async_printful_store.md).
- **Draft-order checkout**, so payment always covers real shipping and tax:
  [`checkoutDraft.ts`](services/functions/src/checkoutDraft.ts),
  [`ordersCreate.ts`](services/functions/src/ordersCreate.ts).
- **Layered content safety** (brand detection, text and image moderation, server
  built prompts): [`architecture/trademark_protection.md`](architecture/trademark_protection.md),
  [`util/moderation.ts`](services/functions/src/util/moderation.ts).
- **Spend and abuse limits** backed by self-expiring Cosmos counters:
  [`util/rateLimit.ts`](services/functions/src/util/rateLimit.ts).
- **Ownership checks** before signing or fetching any file:
  [`util/blobAccess.ts`](services/functions/src/util/blobAccess.ts).
- **Guest sessions with rotating refresh tokens**:
  [`auth/guestTokens.ts`](services/functions/src/auth/guestTokens.ts).
- **A zero-route render app** for CPU-heavy image work:
  [`services/mockups`](services/mockups/README.md).

## Running it locally

You need accounts or emulators for several services, so this is a guide rather
than a one-command setup.

**Prerequisites**

- Node 22 (see `.nvmrc`) and npm
- [Azure Functions Core Tools](https://learn.microsoft.com/azure/azure-functions/functions-run-local) v4
- Azurite or an Azure storage account (blobs and queues)
- A Cosmos DB account or the Cosmos emulator, with the containers listed in
  [`infra/modules/cosmos.bicep`](infra/modules/cosmos.bicep)
- Your own keys for OpenAI, Stripe, Printful and Shippo, as named in
  [`.env.example`](.env.example). Put server settings under `Values` in
  `services/functions/local.settings.json`.

**Steps**

```bash
npm ci
```

```bash
npm run build --workspace @petapp/common
```

```bash
npm run dev:api
```

The API listens on `http://localhost:7071/api`. In another terminal:

```bash
npm run web --workspace @petapp/web
```

For the mobile app use `npm run dev:mobile`, which needs an Expo development
build on a device or simulator.

Generate guest signing keys with `node scripts/generate-guest-jwks.mjs` and set
`GUEST_JWK_PRIVATE` and `GUEST_JWK_PUBLIC`. Sign-in uses placeholder Entra
settings in the app configs; replace them with your own tenant to use it.

## Tests

```bash
npm test --workspaces --if-present
```

About 300 tests cover the API (checkout, ownership, limits, webhooks, returns),
the shared library, the mockup renderer and the mobile app. The API tests mock
Cosmos, Stripe and the vendors, so none of them need credentials.

## Security notes

The project went through a security review before publication; the controls it
added are listed in [docs/architecture.md](docs/architecture.md#security-controls).
It is still unmaintained code: dependencies are as they were when work stopped,
so audit them before reusing anything. See [SECURITY.md](SECURITY.md).

## Known limitations

- Printful VAT is not added to the draft total.
- The "delivered" check for returns accepts any Shippo tracking date.
- The Printful mockup poller and order sync timer are not registered in the
  function entry point.
- The mobile type check reports errors that were never fixed.

## License

Code is released under the [MIT license](LICENSE). The Furrywise name, logos and
artwork are not covered; see [NOTICE.md](NOTICE.md).
