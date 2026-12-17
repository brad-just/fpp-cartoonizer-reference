import { createHash, randomBytes, randomUUID } from 'crypto';
import { importJWK, JWTPayload, jwtVerify, SignJWT, KeyLike } from 'jose';

const ISSUER = process.env.GUEST_TOKEN_ISSUER || 'https://fpp-cartoonizer/api';
const AUDIENCE = process.env.GUEST_TOKEN_AUDIENCE || 'fpp-mobile';
const ACCESS_TTL_SECONDS = Number(process.env.GUEST_ACCESS_TTL || 900);
const REFRESH_SLIDING_TTL_SECONDS = Number(process.env.GUEST_REFRESH_TTL || 60 * 60 * 24 * 30);
const REFRESH_ABSOLUTE_TTL_SECONDS = Number(process.env.GUEST_REFRESH_MAX_TTL || 60 * 60 * 24 * 120);

const PRIVATE_JWK = process.env.GUEST_JWK_PRIVATE && JSON.parse(process.env.GUEST_JWK_PRIVATE);
const PUBLIC_JWK = process.env.GUEST_JWK_PUBLIC && JSON.parse(process.env.GUEST_JWK_PUBLIC);
const ALG = (process.env.GUEST_JWT_ALG || 'RS256') as 'RS256' | 'ES256';
const KID = process.env.GUEST_JWK_KID;

let privateKeyPromise: Promise<KeyLike | Uint8Array> | null = null;
let publicKeyPromise: Promise<KeyLike | Uint8Array> | null = null;

async function getPrivateKey() {
  if (!PRIVATE_JWK) throw new Error('GUEST_JWK_PRIVATE is not configured');
  if (!privateKeyPromise) {
    privateKeyPromise = importJWK(PRIVATE_JWK, ALG);
  }
  return privateKeyPromise;
}

async function getPublicKey() {
  if (PUBLIC_JWK) {
    if (!publicKeyPromise) {
      publicKeyPromise = importJWK(PUBLIC_JWK, ALG);
    }
    return publicKeyPromise;
  }
  if (PRIVATE_JWK) {
    if (!publicKeyPromise) {
      publicKeyPromise = importJWK({ ...PRIVATE_JWK, d: undefined }, ALG);
    }
    return publicKeyPromise;
  }
  throw new Error('No guest JWK configured');
}

export type GuestAccessClaims = JWTPayload & {
  sub: string;
  sid: string;
  fid: string;
  typ: 'guest_access';
};

export type GuestRefreshClaims = JWTPayload & {
  sub: string;
  sid: string;
  fid: string;
  rvr: string; // rotation version (random string)
  typ: 'guest_refresh';
};

export type GuestTokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  accountId: string;
  sessionId: string;
  familyId: string;
  slidingExpiry: number;
  absoluteExpiry: number;
  refreshVersion: string;
  issuedAt: number;
};

export async function mintGuestTokens(input?: { accountId?: string; familyId?: string; sessionId?: string }) {
  const accountId = input?.accountId || randomUUID();
  const familyId = input?.familyId || randomUUID();
  const sessionId = input?.sessionId || randomUUID();
  const issuedAt = Math.floor(Date.now() / 1000);

  const accessToken = await new SignJWT({
    sub: accountId,
    sid: sessionId,
    fid: familyId,
    typ: 'guest_access',
  })
    .setProtectedHeader({ alg: ALG, kid: KID || undefined })
    .setIssuedAt(issuedAt)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime(issuedAt + ACCESS_TTL_SECONDS)
    .sign(await getPrivateKey());

  const refreshVersion = randomBytes(6).toString('base64url');
  const slidingExp = issuedAt + REFRESH_SLIDING_TTL_SECONDS;
  const absoluteExp = issuedAt + REFRESH_ABSOLUTE_TTL_SECONDS;

  const refreshToken = await new SignJWT({
    sub: accountId,
    sid: sessionId,
    fid: familyId,
    rvr: refreshVersion,
    typ: 'guest_refresh',
  })
    .setProtectedHeader({ alg: ALG, kid: KID || undefined })
    .setIssuedAt(issuedAt)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime(absoluteExp)
    .sign(await getPrivateKey());

  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TTL_SECONDS,
    accountId,
    sessionId,
    familyId,
    slidingExpiry: slidingExp,
    absoluteExpiry: absoluteExp,
    refreshVersion,
    issuedAt,
  } satisfies GuestTokenPair;
}

export async function verifyGuestAccessToken(token: string): Promise<GuestAccessClaims> {
  const { payload } = await jwtVerify(token, await getPublicKey(), {
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  if (payload.typ !== 'guest_access') throw new Error('invalid guest token type');
  return payload as GuestAccessClaims;
}

export async function verifyGuestRefreshToken(token: string): Promise<GuestRefreshClaims> {
  const { payload } = await jwtVerify(token, await getPublicKey(), {
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  if (payload.typ !== 'guest_refresh') throw new Error('invalid guest refresh type');
  return payload as GuestRefreshClaims;
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
