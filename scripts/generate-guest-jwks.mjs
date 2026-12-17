#!/usr/bin/env node
// Generate a guest auth JWK keypair for use with GUEST_JWK_PRIVATE / GUEST_JWK_PUBLIC.
import { generateKeyPair, exportJWK } from 'jose';

const argvAlg = process.argv.find((arg) => arg.startsWith('--alg='))?.split('=')[1];
const argvKid = process.argv.find((arg) => arg.startsWith('--kid='))?.split('=')[1];

const ALG = (argvAlg || process.env.GUEST_JWT_ALG || 'RS256').toUpperCase();
const supported = new Set(['ES256', 'RS256']);
if (!supported.has(ALG)) {
  console.error(`Unsupported alg "${ALG}". Use ES256 or RS256 (default ES256).`);
  process.exit(1);
}

const kid = argvKid || process.env.GUEST_JWK_KID || `guest-${Date.now()}`;

const options = ALG === 'ES256' ? { extractable: true } : { extractable: true, modulusLength: 2048 };
const { publicKey, privateKey } = await generateKeyPair(ALG, options);

const pub = await exportJWK(publicKey);
const priv = await exportJWK(privateKey);

pub.kid = kid;
priv.kid = kid;
pub.alg = ALG;
priv.alg = ALG;
pub.use = 'sig';
priv.use = 'sig';

const pretty = process.argv.includes('--pretty');
const stringify = (obj) => JSON.stringify(obj, null, pretty ? 2 : 0);

console.log('Set these environment variables for guest auth:');
console.log(`GUEST_JWT_ALG=${ALG}`);
console.log(`GUEST_JWK_KID=${kid}`);
console.log(`GUEST_JWK_PUBLIC=${stringify(pub)}`);
console.log(`GUEST_JWK_PRIVATE=${stringify(priv)}`);
console.log('\nCopy the PUBLIC value anywhere it needs to verify tokens; keep the PRIVATE value secret.');
console.log('Usage: node scripts/generate-guest-jwks.mjs [--alg=ES256|RS256] [--kid=my-key-id] [--pretty]');
