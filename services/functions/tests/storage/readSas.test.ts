jest.mock('@azure/storage-blob', () => {
  const actual = jest.requireActual('@azure/storage-blob');
  return {
    ...actual,
    StorageSharedKeyCredential: jest.fn().mockImplementation(() => ({})),
    generateBlobSASQueryParameters: jest.fn().mockReturnValue({ toString: () => 'sig=abc' }),
    BlobSASPermissions: { parse: jest.fn(() => 'r') },
    SASProtocol: actual.SASProtocol,
  };
});

const {
  StorageSharedKeyCredential,
  BlobSASPermissions,
  generateBlobSASQueryParameters,
} = jest.requireMock('@azure/storage-blob');

describe('storage/readSas', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STORAGE_ACCOUNT = 'acct';
    process.env.STORAGE_KEY = 'key';
    jest.useFakeTimers().setSystemTime(new Date('2024-04-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('generates SAS URL with provided container and blob name', async () => {
    let blobReadSasUrl!: typeof import('../../src/storage/readSas').blobReadSasUrl;
    await jest.isolateModulesAsync(async () => {
      ({ blobReadSasUrl } = await import('../../src/storage/readSas'));
    });

    const result = blobReadSasUrl('images', 'path/to file.png', 10);

    expect(StorageSharedKeyCredential).toHaveBeenCalledWith('acct', 'key');
    expect(BlobSASPermissions.parse).toHaveBeenCalledWith('r');
    expect(generateBlobSASQueryParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        containerName: 'images',
        blobName: 'path/to file.png',
      }),
      expect.any(Object)
    );
    expect(result.url).toBe('https://acct.blob.core.windows.net/images/path%2Fto%20file.png?sig=abc');
    expect(result.expiresAt).toBe('2024-04-01T00:10:00.000Z');
  });
});
