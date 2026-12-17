import { composeLegalDocumentResponse, recordLegalAcceptance, sanitizeAcceptance } from '../../src/legal/service';
import { getAccountLegal, setAccountLegalAcceptance } from '../../src/db/accountLegal';
import { getSession, setSessionLegalAcceptance } from '../../src/db/sessions';
import { listLegalDocuments } from '../../src/db/legalDocuments';

jest.mock('../../src/db/accountLegal', () => ({
  getAccountLegal: jest.fn(),
  setAccountLegalAcceptance: jest.fn(),
}));

jest.mock('../../src/db/sessions', () => ({
  getSession: jest.fn(),
  setSessionLegalAcceptance: jest.fn(),
}));

jest.mock('../../src/db/legalDocuments', () => ({
  listLegalDocuments: jest.fn(),
}));

const accountLegalMock = getAccountLegal as jest.MockedFunction<typeof getAccountLegal>;
const sessionMock = getSession as jest.MockedFunction<typeof getSession>;
const setAccountMock = setAccountLegalAcceptance as jest.MockedFunction<typeof setAccountLegalAcceptance>;
const setSessionMock = setSessionLegalAcceptance as jest.MockedFunction<typeof setSessionLegalAcceptance>;
const listDocsMock = listLegalDocuments as jest.MockedFunction<typeof listLegalDocuments>;

describe('legal service', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('sanitizes acceptance payloads', () => {
    expect(sanitizeAcceptance(undefined)).toBeNull();
    expect(
      sanitizeAcceptance({
        version: 'v1',
        acceptedAt: '2024-01-01T00:00:00.000Z',
        captureScreenId: 'screen',
        source: 'mobile',
        acceptedByAccountId: 'acct',
      })
    ).toEqual({
      version: 'v1',
      acceptedAt: '2024-01-01T00:00:00.000Z',
      captureScreenId: 'screen',
      source: 'mobile',
    });
  });

  it('composes legal document response with acceptance metadata', async () => {
    listDocsMock.mockResolvedValue([
      {
        id: 'terms',
        title: 'Terms',
        version: 'v1',
        captureScreenId: 'screen-terms',
        updatedAt: '2024-01-01',
        acknowledgementText: 'Agree',
        descriptionBlocks: [],
        previewBullets: undefined,
      },
    ]);
    accountLegalMock.mockResolvedValue({
      legal: {
        terms: {
          version: 'acct-v1',
          acceptedAt: '2024-02-01T00:00:00.000Z',
          captureScreenId: 'account-screen',
        },
      },
    } as any);
    sessionMock.mockResolvedValue({
      legal: {
        terms: {
          version: 'session-v1',
          acceptedAt: '2024-02-02T00:00:00.000Z',
          captureScreenId: 'session-screen',
        },
      },
    } as any);

    const docs = await composeLegalDocumentResponse('acct-1', 'sess-1');

    expect(listDocsMock).toHaveBeenCalled();
    expect(docs).toHaveLength(1);
    expect(docs[0].id).toBe('terms');
    expect(docs[0].captureScreenId).toBe('screen-terms');
    expect(docs[0].acceptance?.account?.version).toBe('acct-v1');
    expect(docs[0].acceptance?.session?.captureScreenId).toBe('session-screen');
  });

  it('records legal acceptance for matching documents', async () => {
    const timestamp = '2024-03-01T00:00:00.000Z';
    jest.spyOn(Date.prototype, 'toISOString').mockReturnValue(timestamp);
    listDocsMock.mockResolvedValue([
      {
        id: 'terms-of-use',
        title: 'Terms',
        version: '2024-03-01-v1',
        captureScreenId: 'terms-mobile',
        descriptionBlocks: [],
      },
      {
        id: 'content-ip',
        title: 'Content & IP',
        version: '2024-03-01-v1',
        captureScreenId: 'content-mobile',
        descriptionBlocks: [],
      },
    ] as any);

    await recordLegalAcceptance({
      accountId: 'acct-1',
      docIds: ['terms-of-use', 'missing-id'],
      source: 'expo-app',
      captureScreenOverrides: {
        'terms-of-use': 'override-screen',
        'content-ip': undefined,
        'cookies-notice': undefined,
      },
      userId: 'user-1',
      sessionId: 'sess-1',
      ip: '203.0.113.1',
      userAgent: 'jest',
    });

    expect(setSessionMock).toHaveBeenCalledWith(
      'acct-1',
      'sess-1',
      'terms-of-use',
      expect.objectContaining({
        version: '2024-03-01-v1',
        captureScreenId: 'override-screen',
        acceptedIp: '203.0.113.1',
        source: 'expo-app',
      })
    );
    expect(setAccountMock).toHaveBeenCalledWith(
      'acct-1',
      'terms-of-use',
      expect.objectContaining({
        acceptedByUserId: 'user-1',
        acceptedBySessionId: 'sess-1',
      })
    );
    expect(setSessionMock).toHaveBeenCalledTimes(1);
    expect(setAccountMock).toHaveBeenCalledTimes(1);
    jest.spyOn(Date.prototype, 'toISOString').mockRestore();
  });

  it('records legal acceptance for guests without user identity', async () => {
    listDocsMock.mockResolvedValue([
      {
        id: 'content-ip',
        title: 'Content & IP',
        version: 'v1',
        captureScreenId: 'content-mobile',
        descriptionBlocks: [],
      },
    ] as any);

    await recordLegalAcceptance({
      accountId: 'acct-guest',
      docIds: ['content-ip'],
      sessionId: 'sess-guest',
      source: 'mobile-app',
    });

    expect(setSessionMock).toHaveBeenCalledWith(
      'acct-guest',
      'sess-guest',
      'content-ip',
      expect.objectContaining({
        version: 'v1',
      })
    );
    expect(setAccountMock).toHaveBeenCalledWith(
      'acct-guest',
      'content-ip',
      expect.objectContaining({
        acceptedByAccountId: 'acct-guest',
      })
    );
  });

  it('skips recording when accountId missing', async () => {
    await expect(
      recordLegalAcceptance({
        accountId: '',
        docIds: ['terms-of-use'],
      })
    ).rejects.toThrow('accountId required');
    expect(setSessionMock).not.toHaveBeenCalled();
  });
});
