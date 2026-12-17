// services/functions/src/util/auth.ts

import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';

const domain   = process.env.B2C_DOMAIN || process.env.B2C_HOST;
const tenant   = process.env.B2C_TENANT;
const tenantId = process.env.B2C_TENANT_ID;
const authority = process.env.B2C_AUTHORITY;
const audience = process.env.B2C_API_AUDIENCE;

const tenantSegment = (tenantId || tenant || '').trim();

if (!domain || !tenantSegment) {
  throw new Error('Missing B2C_DOMAIN or B2C_TENANT_ID/TENANT environment variables.');
}

const baseAuthority = (authority ? authority : `https://${domain}/${tenantSegment}`).replace(/\/$/, '');

const jwks = createRemoteJWKSet(new URL(`${baseAuthority}/discovery/v2.0/keys`));

const allowedIssuerSegments = new Set<string>();
allowedIssuerSegments.add(`${tenantSegment}`);
if (tenant && tenant !== tenantSegment) {
  allowedIssuerSegments.add(tenant);
}
const policy = process.env.B2C_POLICY;
if (policy) {
  for (const seg of Array.from(allowedIssuerSegments)) {
    allowedIssuerSegments.add(`${seg}/${policy}`);
  }
}

const allowedIssuers = Array.from(allowedIssuerSegments).flatMap((seg) => {
  const base = `https://${domain}/${seg}/v2.0`;
  return [base, `${base}/`];
});

export type AuthUser = {
  sub: string;
  email?: string;
  name?: string;
  tfp?: string;
  raw: JWTPayload;
};

const asString = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : undefined;

const firstString = (v: unknown): string | undefined =>
  Array.isArray(v) ? (v.find((x): x is string => typeof x === 'string')) : undefined;

export async function verifyBearer(authorization?: string): Promise<AuthUser | null> {
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice(7);

  const { payload } = await jwtVerify(token, jwks, {
    issuer: allowedIssuers,
    ...(audience ? { audience } : {}),
  });

  // Safely read non-standard B2C claims
  const email = firstString((payload as any)['emails']) ?? asString((payload as any)['email']);
  const name  = asString((payload as any)['name']);
  const tfp   = asString((payload as any)['tfp']) ?? asString((payload as any)['acr']);

  return {
    sub: String(payload.sub),
    email,
    name,
    tfp,
    raw: payload,
  };
}
