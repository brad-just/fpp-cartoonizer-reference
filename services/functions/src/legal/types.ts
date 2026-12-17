export type LegalDocumentId = 'terms-of-use' | 'content-ip' | 'cookies-notice' | (string & {});

export type DescriptionBlock =
  | { type?: 'paragraph'; text?: string }
  | { type?: 'heading'; text?: string }
  | { type?: 'list'; items?: string[] };

export type LegalDocumentDefinition = {
  id: LegalDocumentId;
  title: string;
  version: string;
  updatedAt: string;
  captureScreenId: string;
  acknowledgementText: string;
  descriptionBlocks: DescriptionBlock[];
  previewBullets?: string[];
};

export type LegalAcceptanceRecord = {
  version: string;
  acceptedAt: string;
  acceptedIp?: string;
  userAgent?: string;
  source?: string;
  captureScreenId?: string;
  acceptedByAccountId?: string;
  acceptedBySessionId?: string;
  acceptedByUserId?: string;
};

export type LegalAcceptancePublicRecord = {
  version: string;
  acceptedAt: string;
  source?: string;
  captureScreenId?: string;
};

export type LegalDocumentResponseItem = LegalDocumentDefinition & {
  acceptance?: {
    account?: LegalAcceptancePublicRecord | null;
    session?: LegalAcceptancePublicRecord | null;
  };
};

export type LegalDocumentsResponse = {
  documents: LegalDocumentResponseItem[];
};

export type LegalAcceptanceMarker = {
  documentId: LegalDocumentId;
  version: string;
  acceptedAt?: string;
  scope?: 'account' | 'session';
};
