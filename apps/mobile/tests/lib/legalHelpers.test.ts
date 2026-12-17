import { isDocumentAccepted } from '@/lib/legalHelpers';
import type { LegalDocument } from '@/lib/legalApi';

describe('legalHelpers', () => {
  it('returns false when document missing', () => {
    expect(isDocumentAccepted()).toBe(false);
    expect(isDocumentAccepted(null as unknown as LegalDocument)).toBe(false);
  });

  it('checks acceptance against document version', () => {
    const doc: LegalDocument = {
      id: 'terms-of-use',
      title: 'Terms',
      version: '2024-v1',
      acceptance: {
        account: { version: '2023-v1', acceptedAt: '2023-01-01T00:00:00.000Z' },
        session: { version: '2024-v1', acceptedAt: '2024-01-01T00:00:00.000Z' },
      },
    };
    expect(isDocumentAccepted(doc)).toBe(true);

    const stale: LegalDocument = {
      ...doc,
      version: '2025-v1',
    };
    expect(isDocumentAccepted(stale)).toBe(false);
  });
});
