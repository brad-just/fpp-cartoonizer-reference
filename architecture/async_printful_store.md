# Handling Printful Mockup API Limits for On-Demand Merchandise Previews

## Challenges with Printful's Mockup Generator API

- **Rate limiting:** The V1 Printful API allows roughly 120 calls per minute before returning HTTP 429. The V2 API uses a leaky bucket that averages about two calls per second. Large carts or concurrent users can hit these thresholds quickly.
- **Latency:** High quality mockups often take 10-15 seconds to render. Blocking the UI until every mockup arrives produces a terrible experience.
- **Ephemeral assets:** Printful mockup URLs expire. Persisting them in Azure Blob Storage (optionally behind CDN) avoids repeated rendering and ensures shareable links.

Because of these constraints, mockup generation must be asynchronous, rate-limited, and cached.

## Strategy Overview

1. **Asynchronous generation:** Offload mockup rendering to the backend so the mobile app never waits on Printful in real time.
2. **Work queues:** Pace outbound API calls by draining Azure Storage Queues at a controlled rate.
3. **Stateful caching:** Track per-product mockup state in Cosmos DB and reuse previously rendered assets.
4. **User feedback:** Show placeholders while mockups render and send a push notification once the catalog is ready.

## Pattern 1: Queue-Based Background Generation with Webhook Notifications

### Goals

- Keep the React Native storefront responsive by returning placeholder merchandise cards immediately.
- Use Printful's async mockup endpoint but hide the latency through background processing.
- Notify the user (push + optional in-app refresh) once all requested mockups are available.

### Key Azure Components

- **HTTP-triggered Azure Function** (`CreateMockupBatch`) - accepts preview requests from the app.
- **Azure Storage Queue** (`printful-mockups`) - throttles Printful calls.
- **Queue-triggered Azure Function** (`GeneratePrintfulMockup`) - posts tasks to Printful and records task keys.
- **HTTP-triggered Azure Function** (`PrintfulMockupWebhook`) - receives `mockup_task_finished` callbacks.
- **Azure Blob Storage** - stores finished mockup images and branded placeholders.
- **Cosmos DB (NoSQL)** - maintains `MockupBatch` documents describing per-product state.
- **Notification Function + Queue** (`mockup-ready-notifications`) - sends Expo push or Azure Notification Hub messages once a batch completes.

### Request Sequence

1. **Client submits batch:** The UI calls `POST /mockups` with `cartoonAssetId`, desired `productVariantIds`, and the device's Expo push token (or Notification Hub registration ID).
2. **Server checks cache:** `CreateMockupBatch` reads or creates a `MockupBatch` document keyed by `{userId, cartoonAssetId}`. For each variant:
   - If `status === "complete"` and the blob URL is still valid, reuse it.
   - Otherwise mark the variant `status: "rendering"` and attach the canonical placeholder URL.
3. **Immediate response:** The function returns:
   ```json
   {
     "batchId": "mock_123",
     "products": [
       { "variantId": 4012, "status": "complete", "imageUrl": "https://cdn.../shirt.png" },
       { "variantId": 5123, "status": "rendering", "placeholderUrl": "https://cdn.../mug-placeholder.png" }
     ],
     "pollAfterSeconds": 10
   }
   ```
   The app renders a grid using placeholders for items still rendering, keeping the storefront fast.
4. **Enqueue work:** For every variant not complete, enqueue a queue message:
   ```json
   {
     "batchId": "mock_123",
     "variantId": 5123,
     "userId": "user_9",
     "cartoonAssetUrl": "https://cdn.../pet.png",
     "pushToken": "ExponentPushToken[abc]"
   }
   ```

### Background Processing

- `GeneratePrintfulMockup` dequeues each job, calls `POST /mockup-generator/tasks` with the design file, colors, and placement options, then saves the returned `task_key` in Cosmos DB, moving the variant to `status: "submitted"`.
- To stay under rate limits, restrict concurrent queue processing (e.g. `batchSize: 1`) and add a short delay between Printful requests if telemetry shows 429s.
- If the Printful call fails due to throttling or transient issues, abandon the message so Azure retries with exponential backoff.

### Detecting Completion

1. **Webhook callback:** `PrintfulMockupWebhook` receives the `mockup_task_finished` payload containing the `task_key`. It looks up the corresponding `MockupBatch` entry, downloads the generated images, and writes them to Blob Storage (`mockups/{userId}/{batchId}/{variantId}.png`).
2. **Update state:** The Cosmos DB document for that variant is updated to:
   ```json
   {
     "status": "complete",
     "imageUrls": ["https://cdn.../mockups/...png"],
     "updatedAt": "2024-05-07T18:01:02Z"
   }
   ```
   If multiple views (front/back) exist, store each URL in the `imageUrls` array.
3. **Fallback polling:** A timer-triggered reconciler checks for variants stuck in `submitted` and polls `GET /mockup-generator/tasks/{task_key}` in case Printful fails to deliver the webhook.

### Aggregating Batch Completion

- After every variant update, `PrintfulMockupWebhook` checks the `MockupBatch`. If **all** variants are `complete`, it enqueues a message on `mockup-ready-notifications`.
- A lightweight notification function (`SendMockupNotification`) reads that queue and:
  1. Sends an Expo push notification (or Azure Notification Hubs direct push) containing `{ "type": "mockup-ready", "batchId": "mock_123" }`.
  2. Publishes an optional SignalR message so active sessions can refresh immediately without waiting for the push.

### React Native Storefront Experience

- The store screen renders the initial `products` array. Cards with `status: "rendering"` show a branded placeholder or shimmer effect, CTA text ("Rendering your custom mug...") and disable add-to-cart until the mockup is ready.
- The app enables Expo's background notification handler. When it receives the `mockup-ready` push, it silently calls `GET /mockups/mock_123` to fetch the refreshed array; placeholders are swapped for the real mockups.
- Users can manually refresh by pulling down, calling the same endpoint. Since completed mockups are cached in Blob Storage and Cosmos DB, reloads are instantaneous.
- When the user adds items to cart or revisits the store later, the cached mockups are returned immediately, improving perceived performance.

### Failure Handling and Observability

- **Retries:** Allow 3-5 enqueue retries before marking a variant `status: "failed"`. Expose the failure in the API response so the app can show an inline error and offer a retry button.
- **Telemetry:** Log every state transition (`requested`, `rendering`, `submitted`, `complete`, `failed`) to Application Insights with correlation IDs. This makes it easy to diagnose whether failures originate from queue backlogs, Printful 429s, or webhook delays.
- **Security:** Use Azure Managed Identity or signed SAS URLs for Blob uploads. Sign queue messages (HMAC) so only trusted services can produce jobs.
- **Cleanup:** Apply Blob lifecycle policies to delete stale placeholders and unpurchased mockups after a retention window, while keeping purchased variants indefinitely.

### Why This Pattern Improves the Store

- Users interact with a full merchandise grid instantly rather than waiting for blocking mockup calls.
- Placeholders set expectation that assets are rendering without freezing navigation.
- Push notifications drive re-engagement once every mockup is available, but the app can also poll on demand.
- Azure queues, Functions, and Cosmos DB combine to smooth out Printful rate limits while giving precise visibility into batch progress.

## Pattern 2: On-Demand Parallel Generation with Client Polling (Optional)

Pattern 2 keeps users on a preview screen and polls for individual mockups, trading push notifications for more frequent client-side polling. It is omitted here for brevity but remains a viable alternative when push infrastructure is unavailable.
