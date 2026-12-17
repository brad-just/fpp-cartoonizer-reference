# FPP Cartoonizer

Turn a photo of your pet into a cartoon, preview it on merchandise, and order
prints, shirts and stickers. This is the code behind the Furrywise web and
mobile apps.

> **Reference only.** This project is published to showcase the work. The service
> is no longer running, and no deployment environments are configured.

## Features

- AI cartoon generation from a pet photo, with prompt moderation and brand detection
- Product mockups and fulfilment through Printful
- Card payments through Stripe, shipment tracking through Shippo
- Guest sessions with rotating tokens, and sign-in with Microsoft Entra External ID
- Web and mobile apps sharing their API client and logic

## Architecture

```
Expo web / mobile  ->  Azure Functions API  ->  Cosmos DB, Blob Storage
                              |
                        Storage queues  ->  workers: cartoonize (OpenAI), mockups (Printful)
```

| Path | Contents |
| --- | --- |
| `apps/web`, `apps/mobile` | Expo (React Native) apps |
| `services/functions` | HTTP API and queue workers |
| `services/mockups` | Mockup rendering function app |
| `services/common` | Shared data access and types |
| `packages/api-contract` | OpenAPI description of the API |
| `infra` | Bicep templates for Azure |
| `architecture` | Design notes |

## Getting started

You need Node 22 (see `.nvmrc`), Azure Functions Core Tools, Azurite or a
storage account, and a Cosmos DB account or emulator. Create the containers
listed in `infra/modules/cosmos.bicep`, and set the settings named in
[.env.example](.env.example).

```bash
npm ci
```

```bash
npm run build --workspace @petapp/common
```

```bash
npm run dev:api
```

```bash
npm run web --workspace @petapp/web
```

## Tests

```bash
npm test --workspaces --if-present
```

## Security and license

See [SECURITY.md](SECURITY.md) to report a vulnerability. Code is released under
the [MIT license](LICENSE); brand and artwork are excluded ([NOTICE.md](NOTICE.md)).
