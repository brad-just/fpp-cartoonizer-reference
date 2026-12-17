/**
 * Mockup Rendering Function App
 *
 * This is a dedicated function app for CPU/memory-intensive mockup rendering.
 * It runs on a Consumption plan that scales to zero when idle, keeping costs low.
 *
 * Security: This app has a single lightweight HTTP warmup endpoint to prevent
 * cold starts. The warmup endpoint is anonymous but does minimal work (just responds).
 * All actual mockup rendering is done via queue triggers for isolation.
 */

// Queue worker for mockup rendering
import './workerMockupsLocal';

// HTTP warmup endpoint to prevent cold starts
import './httpWarmup';

export {};
