export type JobStatus = 'queued'|'running'|'done'|'failed'|'moderated';

import type { LocalMockupRenderer, MockupBatchDoc, MockupVariantDoc, MockupVariantStatus } from '@petapp/common';
import type { LegalAcceptanceMarker } from './legal/types';

// Re-export types from common for backward compatibility
export type { MockupBatchDoc, MockupVariantDoc, MockupVariantStatus };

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

// Printful-specific types (not in common)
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
