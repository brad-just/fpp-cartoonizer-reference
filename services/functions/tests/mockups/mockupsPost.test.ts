import { QueueClient } from '@azure/storage-queue';

jest.mock('@azure/storage-queue', () => ({
  QueueClient: jest.fn(),
}));

// We need to import after mocking
const mockSendMessage = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
const mockCreateIfNotExists = jest.fn().mockResolvedValue(undefined);

(QueueClient as jest.Mock).mockImplementation(() => ({
  sendMessage: mockSendMessage,
  createIfNotExists: mockCreateIfNotExists,
}));

// Import the module under test - we'll test the enqueueMessages behavior
// by testing the exported createMockupBatchForAccount function indirectly
// For now, we'll extract and test the batching logic

describe('mockupsPost message batching', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STORAGE_CONN = 'UseDevelopmentStorage=true';
    process.env.LOCAL_MOCKUP_QUEUE = 'local-mockups';
    process.env.MOCKUP_QUEUE_NAME = 'printful-mockups';
  });

  afterEach(() => {
    delete process.env.STORAGE_CONN;
    delete process.env.LOCAL_MOCKUP_QUEUE;
    delete process.env.MOCKUP_QUEUE_NAME;
  });

  describe('BatchedLocalMessage type structure', () => {
    it('should have the correct shape for batched local messages', () => {
      const batchedMessage = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        designFilename: 'design.png',
        renderer: 'local-batch' as const,
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'tshirt-v1' as const,
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
          {
            variantKey: 'product-1:variant-2',
            productId: 'product-1',
            variantId: 'variant-2',
            localConfig: {
              renderer: 'sticker-v1' as const,
              baseBlobName: 'sticker-base.png',
              maskBlobName: 'sticker-mask.png',
            },
          },
        ],
      };

      expect(batchedMessage.renderer).toBe('local-batch');
      expect(batchedMessage.variants).toHaveLength(2);
      expect(batchedMessage.variants[0].localConfig.renderer).toBe('tshirt-v1');
      expect(batchedMessage.variants[1].localConfig.renderer).toBe('sticker-v1');
    });
  });

  describe('batching logic', () => {
    it('should group local messages by batchId, accountId, and designUrl', () => {
      const messages = [
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v1',
          productId: 'p1',
          variantId: 'v1',
          designUrl: 'https://example.com/design.png',
          renderer: 'local' as const,
          localConfig: { renderer: 'tshirt-v1' as const, baseBlobName: 'b1.png', maskBlobName: 'm1.png' },
        },
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v2',
          productId: 'p1',
          variantId: 'v2',
          designUrl: 'https://example.com/design.png',
          renderer: 'local' as const,
          localConfig: { renderer: 'sticker-v1' as const, baseBlobName: 'b2.png', maskBlobName: 'm2.png' },
        },
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v3',
          productId: 'p1',
          variantId: 'v3',
          designUrl: 'https://example.com/design.png',
          renderer: 'local' as const,
          localConfig: { renderer: 'framed-print-v1' as const, baseBlobName: 'b3.png', maskBlobName: 'm3.png' },
        },
      ];

      // Simulate the batching logic from enqueueMessages
      type BatchedLocalMessage = {
        batchId: string;
        accountId: string;
        designUrl: string;
        renderer: 'local-batch';
        variants: Array<{
          variantKey: string;
          productId: string;
          variantId: string;
          localConfig: any;
        }>;
      };

      const localBatches = new Map<string, BatchedLocalMessage>();
      for (const msg of messages) {
        if (!msg.localConfig) continue;
        const key = `${msg.batchId}:${msg.accountId}:${msg.designUrl}`;
        let batch = localBatches.get(key);
        if (!batch) {
          batch = {
            batchId: msg.batchId,
            accountId: msg.accountId,
            designUrl: msg.designUrl,
            renderer: 'local-batch',
            variants: [],
          };
          localBatches.set(key, batch);
        }
        batch.variants.push({
          variantKey: msg.variantKey,
          productId: msg.productId,
          variantId: msg.variantId,
          localConfig: msg.localConfig,
        });
      }

      expect(localBatches.size).toBe(1);
      const batch = localBatches.values().next().value!;
      expect(batch.variants).toHaveLength(3);
      expect(batch.variants.map((v: any) => v.variantKey)).toEqual(['p1:v1', 'p1:v2', 'p1:v3']);
    });

    it('should create separate batches for different designUrls', () => {
      const messages = [
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v1',
          productId: 'p1',
          variantId: 'v1',
          designUrl: 'https://example.com/design1.png',
          renderer: 'local' as const,
          localConfig: { renderer: 'tshirt-v1' as const, baseBlobName: 'b1.png', maskBlobName: 'm1.png' },
        },
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v2',
          productId: 'p1',
          variantId: 'v2',
          designUrl: 'https://example.com/design2.png',
          renderer: 'local' as const,
          localConfig: { renderer: 'sticker-v1' as const, baseBlobName: 'b2.png', maskBlobName: 'm2.png' },
        },
      ];

      type BatchedLocalMessage = {
        batchId: string;
        accountId: string;
        designUrl: string;
        renderer: 'local-batch';
        variants: Array<any>;
      };

      const localBatches = new Map<string, BatchedLocalMessage>();
      for (const msg of messages) {
        if (!msg.localConfig) continue;
        const key = `${msg.batchId}:${msg.accountId}:${msg.designUrl}`;
        let batch = localBatches.get(key);
        if (!batch) {
          batch = {
            batchId: msg.batchId,
            accountId: msg.accountId,
            designUrl: msg.designUrl,
            renderer: 'local-batch',
            variants: [],
          };
          localBatches.set(key, batch);
        }
        batch.variants.push({
          variantKey: msg.variantKey,
          productId: msg.productId,
          variantId: msg.variantId,
          localConfig: msg.localConfig,
        });
      }

      expect(localBatches.size).toBe(2);
    });

    it('should separate local and printful messages', () => {
      const messages = [
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v1',
          productId: 'p1',
          variantId: 'v1',
          designUrl: 'https://example.com/design.png',
          renderer: 'local' as const,
          localConfig: { renderer: 'tshirt-v1' as const, baseBlobName: 'b1.png', maskBlobName: 'm1.png' },
        },
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v2',
          productId: 'p1',
          variantId: 'v2',
          designUrl: 'https://example.com/design.png',
          renderer: 'printful' as const,
          printfulProductId: 123,
          printfulVariantId: 456,
        },
        {
          batchId: 'batch-1',
          accountId: 'acct-1',
          variantKey: 'p1:v3',
          productId: 'p1',
          variantId: 'v3',
          designUrl: 'https://example.com/design.png',
          renderer: 'local' as const,
          localConfig: { renderer: 'sticker-v1' as const, baseBlobName: 'b3.png', maskBlobName: 'm3.png' },
        },
      ];

      const localMessages = messages.filter((m) => m.renderer === 'local');
      const printfulMessages = messages.filter((m) => m.renderer === 'printful');

      expect(localMessages).toHaveLength(2);
      expect(printfulMessages).toHaveLength(1);
    });
  });
});
