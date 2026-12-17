// Test the message parsing and type guards for workerMockupsLocal

describe('workerMockupsLocal message parsing', () => {
  // Inline the type guards to test them in isolation
  const SUPPORTED_RENDERERS = ['tshirt-v1', 'framed-print-v1', 'sticker-v1'];

  function isSupportedRenderer(value: unknown): boolean {
    return typeof value === 'string' && SUPPORTED_RENDERERS.includes(value);
  }

  function isSingleVariantMessage(value: any): boolean {
    return (
      value &&
      typeof value.batchId === 'string' &&
      typeof value.accountId === 'string' &&
      typeof value.variantKey === 'string' &&
      typeof value.productId === 'string' &&
      typeof value.variantId === 'string' &&
      typeof value.designUrl === 'string' &&
      value.renderer === 'local' &&
      value.localConfig &&
      typeof value.localConfig.renderer === 'string' &&
      isSupportedRenderer(value.localConfig.renderer) &&
      typeof value.localConfig.baseBlobName === 'string' &&
      typeof value.localConfig.maskBlobName === 'string'
    );
  }

  function isBatchedMessage(value: any): boolean {
    return (
      value &&
      typeof value.batchId === 'string' &&
      typeof value.accountId === 'string' &&
      typeof value.designUrl === 'string' &&
      value.renderer === 'local-batch' &&
      Array.isArray(value.variants) &&
      value.variants.length > 0 &&
      value.variants.every(
        (v: any) =>
          typeof v.variantKey === 'string' &&
          typeof v.productId === 'string' &&
          typeof v.variantId === 'string' &&
          v.localConfig &&
          typeof v.localConfig.renderer === 'string' &&
          isSupportedRenderer(v.localConfig.renderer) &&
          typeof v.localConfig.baseBlobName === 'string' &&
          typeof v.localConfig.maskBlobName === 'string'
      )
    );
  }

  function isQueueMessage(value: any): boolean {
    return isSingleVariantMessage(value) || isBatchedMessage(value);
  }

  describe('isSingleVariantMessage', () => {
    it('should return true for valid single variant message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        variantKey: 'product-1:variant-1',
        productId: 'product-1',
        variantId: 'variant-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local',
        localConfig: {
          renderer: 'tshirt-v1',
          baseBlobName: 'base.png',
          maskBlobName: 'mask.png',
        },
      };

      expect(isSingleVariantMessage(message)).toBe(true);
    });

    it('should return false for batched message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [],
      };

      expect(isSingleVariantMessage(message)).toBe(false);
    });

    it('should return false for missing localConfig', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        variantKey: 'product-1:variant-1',
        productId: 'product-1',
        variantId: 'variant-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local',
      };

      expect(isSingleVariantMessage(message)).toBeFalsy();
    });

    it('should return false for unsupported renderer', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        variantKey: 'product-1:variant-1',
        productId: 'product-1',
        variantId: 'variant-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local',
        localConfig: {
          renderer: 'unsupported-renderer',
          baseBlobName: 'base.png',
          maskBlobName: 'mask.png',
        },
      };

      expect(isSingleVariantMessage(message)).toBe(false);
    });
  });

  describe('isBatchedMessage', () => {
    it('should return true for valid batched message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'tshirt-v1',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
        ],
      };

      expect(isBatchedMessage(message)).toBe(true);
    });

    it('should return true for batched message with multiple variants', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'tshirt-v1',
              baseBlobName: 'tshirt-base.png',
              maskBlobName: 'tshirt-mask.png',
            },
          },
          {
            variantKey: 'product-1:variant-2',
            productId: 'product-1',
            variantId: 'variant-2',
            localConfig: {
              renderer: 'sticker-v1',
              baseBlobName: 'sticker-base.png',
              maskBlobName: 'sticker-mask.png',
            },
          },
          {
            variantKey: 'product-1:variant-3',
            productId: 'product-1',
            variantId: 'variant-3',
            localConfig: {
              renderer: 'framed-print-v1',
              baseBlobName: 'print-base.png',
              maskBlobName: 'print-mask.png',
            },
          },
        ],
      };

      expect(isBatchedMessage(message)).toBe(true);
      expect(message.variants).toHaveLength(3);
    });

    it('should return false for empty variants array', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [],
      };

      expect(isBatchedMessage(message)).toBe(false);
    });

    it('should return false for single variant message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        variantKey: 'product-1:variant-1',
        productId: 'product-1',
        variantId: 'variant-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local',
        localConfig: {
          renderer: 'tshirt-v1',
          baseBlobName: 'base.png',
          maskBlobName: 'mask.png',
        },
      };

      expect(isBatchedMessage(message)).toBe(false);
    });

    it('should return false if any variant has invalid localConfig', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'tshirt-v1',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
          {
            variantKey: 'product-1:variant-2',
            productId: 'product-1',
            variantId: 'variant-2',
            localConfig: {
              renderer: 'invalid-renderer',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
        ],
      };

      expect(isBatchedMessage(message)).toBe(false);
    });

    it('should return false if any variant is missing required fields', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            // missing variantId
            localConfig: {
              renderer: 'tshirt-v1',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
        ],
      };

      expect(isBatchedMessage(message)).toBe(false);
    });
  });

  describe('isQueueMessage', () => {
    it('should return true for single variant message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        variantKey: 'product-1:variant-1',
        productId: 'product-1',
        variantId: 'variant-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local',
        localConfig: {
          renderer: 'tshirt-v1',
          baseBlobName: 'base.png',
          maskBlobName: 'mask.png',
        },
      };

      expect(isQueueMessage(message)).toBe(true);
    });

    it('should return true for batched message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'tshirt-v1',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
        ],
      };

      expect(isQueueMessage(message)).toBe(true);
    });

    it('should return false for invalid message', () => {
      expect(isQueueMessage(null)).toBeFalsy();
      expect(isQueueMessage(undefined)).toBeFalsy();
      expect(isQueueMessage({})).toBeFalsy();
      expect(isQueueMessage({ renderer: 'unknown' })).toBeFalsy();
    });
  });

  describe('parseMessage simulation', () => {
    function parseMessage(entry: unknown): any | null {
      if (!entry) return null;
      if (isQueueMessage(entry)) return entry;
      if (typeof entry === 'string') {
        try {
          const decoded = Buffer.from(entry, 'base64').toString('utf8');
          const parsed = JSON.parse(decoded);
          if (isQueueMessage(parsed)) return parsed;
        } catch {
          try {
            const parsed = JSON.parse(entry);
            if (isQueueMessage(parsed)) return parsed;
          } catch {
            return null;
          }
        }
      }
      return null;
    }

    it('should parse base64 encoded batched message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'tshirt-v1',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
        ],
      };

      const encoded = Buffer.from(JSON.stringify(message)).toString('base64');
      const parsed = parseMessage(encoded);

      expect(parsed).not.toBeNull();
      expect(parsed.renderer).toBe('local-batch');
      expect(parsed.variants).toHaveLength(1);
    });

    it('should parse JSON string message', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'sticker-v1',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
        ],
      };

      const jsonString = JSON.stringify(message);
      const parsed = parseMessage(jsonString);

      expect(parsed).not.toBeNull();
      expect(parsed.renderer).toBe('local-batch');
    });

    it('should parse object message directly', () => {
      const message = {
        batchId: 'batch-1',
        accountId: 'acct-1',
        designUrl: 'https://example.com/design.png',
        renderer: 'local-batch',
        variants: [
          {
            variantKey: 'product-1:variant-1',
            productId: 'product-1',
            variantId: 'variant-1',
            localConfig: {
              renderer: 'framed-print-v1',
              baseBlobName: 'base.png',
              maskBlobName: 'mask.png',
            },
          },
        ],
      };

      const parsed = parseMessage(message);

      expect(parsed).not.toBeNull();
      expect(parsed.renderer).toBe('local-batch');
    });
  });
});
