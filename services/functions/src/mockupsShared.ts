import { MockupBatchDoc, MockupVariantDoc } from '@petapp/common';
import { makeReadUrl } from '@petapp/common';

const MOCKUP_CONTAINER = process.env.MOCKUP_CONTAINER || process.env.MOCKUP_ASSETS_CONTAINER || 'mockups';

export type MockupVariantView = {
  key: string;
  productId: string;
  variantId: string;
  status: MockupVariantDoc['status'];
  placeholderUrl?: string | null;
  imageUrls?: string[];
  imageBlobNames?: string[];
  imageContainer?: string;
  updatedAt: string;
  completedAt?: string;
  submittedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  attempts?: number;
  failureCount?: number;
};

export type MockupBatchView = {
  batchId: string;
  status: MockupBatchDoc['status'];
  cartoonAssetId: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  products: MockupVariantView[];
  requestedVariants: string[];
};

async function resolveBlobUrls(blobNames: string[] | undefined): Promise<string[]> {
  if (!blobNames?.length) return [];
  return Promise.all(
    blobNames.map(async (blobName) => {
      try {
        return await makeReadUrl(MOCKUP_CONTAINER, blobName, 240);
      } catch (err) {
        console.warn('[mockupsShared] Failed to generate SAS for', blobName, err);
        return '';
      }
    })
  );
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  const set = new Set<string>();
  for (const value of values) {
    if (value && value.trim()) set.add(value.trim());
  }
  return Array.from(set);
}

export async function toMockupBatchView(doc: MockupBatchDoc): Promise<MockupBatchView> {
  const variants: MockupVariantView[] = await Promise.all(
    (doc.products ?? []).map(async (variant) => {
      const sasUrls = await resolveBlobUrls(variant.imageBlobNames);
      const combined = uniqueStrings([...sasUrls, ...(variant.imageUrls ?? [])]);
      const view: MockupVariantView = {
        key: variant.key,
        productId: variant.productId,
        variantId: variant.variantId,
        status: variant.status,
        placeholderUrl: variant.placeholderUrl ?? doc.placeholderUrl ?? undefined,
        imageUrls: combined.length ? combined : undefined,
        imageBlobNames: variant.imageBlobNames?.length ? [...variant.imageBlobNames] : undefined,
        imageContainer: variant.imageBlobNames?.length ? MOCKUP_CONTAINER : undefined,
        updatedAt: variant.updatedAt,
        completedAt: variant.completedAt,
        submittedAt: variant.submittedAt,
        errorCode: variant.errorCode,
        errorMessage: variant.errorMessage,
        attempts: variant.attempts,
        failureCount: variant.failureCount,
      };
      return view;
    })
  );

  return {
    batchId: doc.id,
    status: doc.status,
    cartoonAssetId: doc.cartoonAssetId,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    completedAt: doc.completedAt,
    requestedVariants: Array.isArray(doc.requestedVariants) ? doc.requestedVariants : [],
    products: variants,
  };
}
