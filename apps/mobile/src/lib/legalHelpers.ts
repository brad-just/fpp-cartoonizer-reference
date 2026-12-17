import type { LegalDocument } from './legalApi';

export type LegalAcceptanceMarker = {
  documentId: string;
  version: string;
  acceptedAt?: string;
  scope?: 'account' | 'session';
};

export function isDocumentAccepted(doc?: LegalDocument | null): boolean {
  if (!doc) return false;
  const accountVersion = doc.acceptance?.account?.version;
  const sessionVersion = doc.acceptance?.session?.version;
  return accountVersion === doc.version || sessionVersion === doc.version;
}

export function getAcceptanceMarker(doc?: LegalDocument | null): LegalAcceptanceMarker | null {
  if (!doc) return null;
  const source =
    doc.acceptance?.account
      ? { ...doc.acceptance.account, scope: 'account' as const }
      : doc.acceptance?.session
      ? { ...doc.acceptance.session, scope: 'session' as const }
      : null;
  if (!source) return null;
  return {
    documentId: doc.id,
    version: source.version,
    acceptedAt: source.acceptedAt,
    scope: source.scope,
  };
}

export function getContentIpAcceptance(documents: LegalDocument[]): LegalAcceptanceMarker | null {
  const doc = documents.find((d) => d.id === 'content-ip');
  return getAcceptanceMarker(doc);
}
