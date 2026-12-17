# Common Shared Code

This package contains shared code used by both the main functions app (`@petapp/functions`) and the mockups service (`@petapp/mockups`).

## Contents

### Database (`src/db/`)
- `client.ts` - Cosmos DB client configuration
- `cosmos.ts` - Cosmos DB utilities
- `mockupBatches.ts` - Mockup batch CRUD operations
- `catalog.ts` - Catalog types and utilities
- `petAssets.ts` - Pet asset operations

### Utilities (`src/util/`)
- `storage.ts` - Azure Blob Storage and Queue Storage clients

### Mockups (`src/`)
- `mockupsProcessor.ts` - Shared mockup completion and upload functions

### Types (`src/`)
- `types.ts` - Shared TypeScript type definitions
- `legal/types.ts` - Legal acceptance types
- `shared.ts` - Common utility types and functions

## Usage

Import from this package in other workspace packages:

```typescript
import {
  // Database
  getMockupBatch,
  updateVariant,
  upsertMockupBatch,

  // Storage
  blobService,

  // Mockups
  completeVariantWithUploads,
  completeVariantFromUrls,

  // Types
  MockupBatchDoc,
  MockupVariantDoc,
  LocalMockupRenderer
} from '@petapp/common';
```

## Building

```bash
npm run build
```

This compiles TypeScript to `dist/` with declaration files for type checking.

## Testing

```bash
npm test
```

Tests are colocated with the shared code in `tests/`:
- `tests/db/mockupBatches.test.ts` - Mockup batch operations tests
- `tests/db/catalog.test.ts` - Catalog utilities tests
- `tests/db/client.test.ts` - Cosmos DB client tests

All tests use Jest with ts-jest for TypeScript support.

## Dependencies

- `@azure/cosmos` - Cosmos DB client
- `@azure/storage-blob` - Blob Storage client
- `@azure/storage-queue` - Queue Storage client

## Architecture

This package is consumed as a workspace dependency using `file:../common` in package.json. Changes to this package require rebuilding before they're visible to consuming packages.
