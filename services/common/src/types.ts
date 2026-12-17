export type JobStatus = 'queued'|'running'|'done'|'failed'|'moderated';

import type { LocalMockupRenderer } from './db/catalog';
import type { LegalAcceptanceMarker } from './legal/types';

export interface ModerationSummary {
  id?: string;
  model?: string;
  flagged: boolean;
  categories?: string[];
  categoryScores?: Record<string, number>;
  createdAt?: string;
  reason?: string;
}

export interface JobModeration {
  blocked: boolean;
  reason?: string;
  prompt?: ModerationSummary;
  image?: ModerationSummary;
  createdAt: string;
}

export interface JobDoc {
  id: string;
  accountId: string;
  petId: string;
  sourceBlobName: string;
  style?: string;
  species?: string;
  status: JobStatus;
  resultBlobName?: string;
  err?: string;
  createdAt: string;
  updatedAt: string;
  moderation?: JobModeration;
  contentIpAcceptance?: LegalAcceptanceMarker;
}

export interface PetAssetUpsert {
  accountId: string;
  petId: string;
  sourceBlobName: string;
  resultBlobName: string;
  when: string;
}

export type MockupVariantStatus = 'rendering' | 'submitted' | 'complete' | 'failed';

export type MockupPrintfulFile = {
  key?: string;
  type?: string;
  placement?: string;
  orientation?: string;
  useCartAsset?: boolean;
  url?: string;
  filename?: string;
  productTemplateId?: number;
  position?: {
    area_width?: number;
    area_height?: number;
    width?: number;
    height?: number;
    top?: number;
    left?: number;
  };
};

export type MockupPrintfulOption = {
  id: string;
  value: string | number | boolean;
};

export interface MockupVariantDoc {
  key: string;
  productId: string;
  variantId: string;
  printfulProductId?: number;
  printfulVariantId?: number;
  productTemplateId?: number;
  generator?: 'printful' | 'local';
  localConfig?: {
    renderer: LocalMockupRenderer;
    baseBlobName: string;
    maskBlobName: string;
    shadingBlobName?: string;
    overlayBlobName?: string;
    maskType?: 'luma' | 'alpha';
    resizeFit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside';
    allowEnlargement?: boolean;
    maskFeather?: number;
    maskThreshold?: number;
    outputWidth?: number;
    outputHeight?: number;
    designArea?: {
      width: number;
      height: number;
      top: number;
      left: number;
    };
  };
  placeholderUrl?: string | null;
  status: MockupVariantStatus;
  taskKey?: string;
  attempts?: number;
  failureCount?: number;
  errorCode?: string;
  errorMessage?: string;
  imageBlobNames?: string[];
  imageUrls?: string[]; // cached CDN urls if already generated
  printfulFiles?: MockupPrintfulFile[];
  printfulOptions?: MockupPrintfulOption[];
  sourceAssetUrl?: string;
  submittedAt?: string;
  completedAt?: string;
  updatedAt: string;
  createdAt: string;
}

export interface MockupBatchDoc {
  id: string;
  accountId: string;
  cartoonAssetId: string;
  cartoonAssetBlobName?: string | null;
  cartoonAssetUrl?: string | null;
  pushToken?: string | null;
  status: 'pending' | 'processing' | 'complete' | 'partial' | 'failed';
  products: MockupVariantDoc[];
  requestedVariants: string[];
  placeholderUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  cacheKey?: string;
  notificationHistory?: Array<{ channel: 'push' | 'signalr'; at: string }>;
  errorMessage?: string;
}
