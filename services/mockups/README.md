# Mockup Rendering Function App

This is a dedicated, isolated function app for CPU/memory-intensive mockup rendering. It runs on an Azure Functions Consumption plan that scales to zero when idle.

## Security Architecture

### Zero HTTP Attack Surface
This function app has **NO HTTP endpoints** - only queue triggers. This prevents:
- Anonymous endpoint attacks (e.g., `/api/auth/guest/init` spam)
- Unauthorized API access
- CORS vulnerabilities
- Authentication bypass attempts

### What's Included
- ✅ `workerMockupsLocal` - Queue trigger for local mockup rendering
- ✅ Shared database utilities (`@petapp/shared/db/*`)
- ✅ Shared storage utilities (`@petapp/shared/util/*`)
- ✅ Minimal dependencies (only what's needed for rendering)

### What's Excluded
- ❌ All HTTP endpoints
- ❌ Authentication endpoints
- ❌ Webhooks
- ❌ Admin APIs
- ❌ Other queue workers (cartoonize, printful, etc.)
- ❌ Unnecessary dependencies (stripe, jose, openai, shippo)

## Configuration

### host.json
Optimized for long-running image processing:
- **Function timeout**: 10 minutes (vs 30 seconds for HTTP)
- **Queue visibility timeout**: 10 minutes (prevents premature retries)
- **Batch size**: 1 (process one message at a time)

### Dependencies
- **Sharp**: Image processing library
- **Azure SDKs**: Cosmos DB, Storage (Blob + Queue)
- **TypeScript**: Build tooling

**Not included** (unlike main app):
- stripe, openai, shippo, jose (JWT)

## Development

### Build
```bash
npm run build --workspace @petapp/functions-mockups
```

### Test
```bash
npm test --workspace @petapp/functions-mockups
```

### Run Locally
```bash
npm start --workspace @petapp/functions-mockups
# Runs on port 7072 (vs 7071 for main app)
```

## Deployment

The GitHub Actions workflow automatically:
1. Runs tests
2. Builds TypeScript
3. Creates deployment package
4. Deploys to `func-petapp-mockups-{env}`

### Package Contents
```
functionapp-mockups.zip
├── host.json              # Mockup-specific config
├── dist/                  # Compiled TypeScript
│   ├── index.js          # Entry point (imports workerMockupsLocal only)
│   ├── workerMockupsLocal.js
│   ├── mockupsProcessor.js
│   └── [shared code from @petapp/shared]
├── node_modules/          # All workspace dependencies
└── package*.json
```

## Shared Code

This app imports shared code from the `@petapp/common` workspace package:

```typescript
import {
  blobService,
  getMockupBatch,
  updateVariant,
  completeVariantWithUploads,
  MockupVariantDoc,
  LocalMockupRenderer
} from '@petapp/common';
```

The common package (`services/common`) contains:
- Database clients and utilities (Cosmos DB)
- Storage utilities (Azure Blob/Queue Storage)
- Mockup batch operations
- Shared type definitions
- Mockup processor functions

This eliminates code duplication between the main functions app and the mockups service.

## Infrastructure

### Consumption Plan
- **SKU**: Y1 (Consumption)
- **Scales to zero** when idle (no cost)
- **Auto-scales** based on queue depth
- **Memory**: Dynamically allocated

### Environment Variables
All required variables are set in [infra/modules/functionapp-mockups.bicep](../../infra/modules/functionapp-mockups.bicep):

- `STORAGE_CONN` - Azure Storage connection string
- `COSMOS_CONN_STRING` - Cosmos DB connection string
- `COSMOS_DB_ID` - Cosmos database name
- `LOCAL_MOCKUP_QUEUE` - Queue name (`local-mockups`)
- `MOCKUP_CONTAINER` - Blob container for rendered mockups
- `MOCKUP_ASSETS_CONTAINER` - Blob container for mockup templates

## Tests

Tests are located in `tests/` and cover:

### mockupsProcessor.test.ts
- Completing variants with uploads
- Merging existing images with new renders
- Enqueueing push notifications
- Skip logic for already-complete variants

### workerMockupsLocal.test.ts
- Message parsing (base64, JSON, object)
- Type guards for single vs batched messages
- Validation of required fields
- Renderer support detection

## Monitoring

Use Application Insights to monitor:
- Queue processing latency
- Memory usage during Sharp operations
- Asset cache hit rate
- Render failures

Query example:
```kusto
traces
| where cloud_RoleName == "func-petapp-mockups-dev"
| where message contains "[mockupsLocal]"
| project timestamp, message, customDimensions
```

## Cost Optimization

This architecture minimizes costs by:
1. **Consumption plan** - Only pay when processing
2. **Scales to zero** - No idle costs
3. **Minimal dependencies** - Faster cold starts
4. **Asset caching** - Reduces blob download costs
5. **Sequential processing** - Prevents memory spikes

## Migration Notes

If you need to move back to the main app:
1. Add `workerMockupsLocal` import to `services/functions/src/index.ts`
2. Remove `disableLocalMockupQueue` from main app Bicep config
3. Update workflow to skip mockup app deployment
