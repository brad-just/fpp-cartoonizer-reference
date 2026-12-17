import { ensureTerms } from '@/lib/legalEnsure';
import { fetchLegalDocuments } from '@/lib/legalApi';
import { clearUserAuthTokens } from '@/lib/session';

jest.mock('@/lib/legalApi', () => ({
  fetchLegalDocuments: jest.fn(),
}));

jest.mock('@/lib/session', () => ({
  clearUserAuthTokens: jest.fn(),
}));

describe('ensureTerms', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns ok when all documents accepted', async () => {
    (fetchLegalDocuments as jest.Mock).mockResolvedValue({
      documents: [
        {
          id: 'content-ip',
          title: 'Content & IP',
          version: 'v1',
          captureScreenId: 'content',
          descriptionBlocks: [],
          acceptance: {
            account: { version: 'v1', acceptedAt: '2024-01-01T00:00:00Z' },
          },
        },
      ],
    });

    const result = await ensureTerms();

    expect(result.ok).toBe(true);
    expect(result.pendingDocuments).toHaveLength(0);
    expect(clearUserAuthTokens).not.toHaveBeenCalled();
  });

  it('signs out when pending documents exist', async () => {
    (fetchLegalDocuments as jest.Mock).mockResolvedValue({
      documents: [
        {
          id: 'content-ip',
          title: 'Content & IP',
          version: 'v2',
          captureScreenId: 'content',
          descriptionBlocks: [],
        },
      ],
    });

    const result = await ensureTerms();

    expect(result.ok).toBe(false);
    expect(result.pendingDocuments).toHaveLength(1);
    expect(clearUserAuthTokens).toHaveBeenCalledWith('legal_required');
  });

  it('does not sign out when allowPending is true', async () => {
    (fetchLegalDocuments as jest.Mock).mockResolvedValue({
      documents: [
        {
          id: 'content-ip',
          title: 'Content & IP',
          version: 'v2',
          captureScreenId: 'content',
          descriptionBlocks: [],
        },
      ],
    });

    const result = await ensureTerms({ allowPending: true });

    expect(result.ok).toBe(false);
    expect(result.pendingDocuments).toHaveLength(1);
    expect(clearUserAuthTokens).not.toHaveBeenCalled();
  });
});
