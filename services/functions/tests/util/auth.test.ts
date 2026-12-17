import type { JWTPayload } from 'jose';

jest.mock('jose', () => ({
  createRemoteJWKSet: jest.fn(() => 'jwks'),
  jwtVerify: jest.fn(),
}));

const mockedJose = jest.requireMock('jose') as { jwtVerify: jest.Mock };

describe('util/auth verifyBearer', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...ORIGINAL_ENV,
      B2C_DOMAIN: 'example.com',
      B2C_TENANT_ID: 'tenant',
      B2C_API_AUDIENCE: 'aud',
    };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('returns null when header missing or not Bearer', async () => {
    let verifyBearer!: typeof import('../../src/util/auth').verifyBearer;
    await jest.isolateModulesAsync(async () => {
      ({ verifyBearer } = await import('../../src/util/auth'));
    });
    await expect(verifyBearer(undefined)).resolves.toBeNull();
    await expect(verifyBearer('Basic token')).resolves.toBeNull();
  });

  it('verifies token and maps payload fields', async () => {
    const payload: JWTPayload = {
      sub: 'user-1',
      name: 'Tester',
      emails: ['test@example.com'],
      tfp: 'B2C_1_signin',
    };
    mockedJose.jwtVerify.mockResolvedValue({ payload });

    let verifyBearer!: typeof import('../../src/util/auth').verifyBearer;
    await jest.isolateModulesAsync(async () => {
      ({ verifyBearer } = await import('../../src/util/auth'));
    });
    const result = await verifyBearer('Bearer token123');

    expect(mockedJose.jwtVerify).toHaveBeenCalledWith('token123', expect.anything(), expect.objectContaining({
      issuer: expect.arrayContaining(['https://example.com/tenant/v2.0']),
      audience: 'aud',
    }));
    expect(result).toEqual({
      sub: 'user-1',
      email: 'test@example.com',
      name: 'Tester',
      tfp: 'B2C_1_signin',
      raw: payload,
    });
  });
});
