import {
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  sign,
  type KeyObject
} from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// Must match the Worker's RELAY_JWT_AUDIENCE (cloud/apps/zotz-mobile-relay/wrangler.jsonc).
const RELAY_JWT_AUDIENCE = 'orca-relay'

export type ZotzOwnRelayHostKey = {
  kid: string
  privateKey: KeyObject
  publicJwk: JsonWebKey & { kid: string }
}

/** This desktop's ES256 key for the own relay; the Worker's RELAY_JWKS lists its public half. */
export function loadOrCreateZotzOwnRelayHostKey(file: string): ZotzOwnRelayHostKey {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    writeFileSync(file, JSON.stringify(privateKey.export({ format: 'jwk' })), {
      mode: 0o600,
      flag: 'wx'
    })
  }
  const privateKey = createPrivateKey({
    key: JSON.parse(readFileSync(file, 'utf8')),
    format: 'jwk'
  })
  const { kty, crv, x, y } = privateKey.export({ format: 'jwk' })
  // RFC 7638 thumbprint: a stable kid, so the JWKS can list several desktops.
  const kid = createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('base64url')
  return { kid, privateKey, publicJwk: { kty, crv, x, y, kid, alg: 'ES256', use: 'sig' } }
}

export function zotzOwnRelayJwks(key: ZotzOwnRelayHostKey): { keys: JsonWebKey[] } {
  return { keys: [key.publicJwk] }
}

const encodeSegment = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url')

/** The `host-control` JWT that Orca's token endpoint would mint, signed locally. */
export function mintZotzOwnRelayHostJwt(input: {
  key: ZotzOwnRelayHostKey
  userId: string
  profileId: string
  relayHostId: string
  now: number
  ttlMs: number
}): { relayToken: string; expiresAt: number } {
  const iat = Math.floor(input.now / 1000)
  const exp = iat + Math.floor(input.ttlMs / 1000)
  const signingInput = `${encodeSegment({ alg: 'ES256', typ: 'JWT', kid: input.key.kid })}.${encodeSegment(
    {
      sub: input.userId,
      prof: input.profileId,
      relayHostId: input.relayHostId,
      purpose: 'host-control',
      aud: RELAY_JWT_AUDIENCE,
      iat,
      exp
    }
  )}`
  const signature = sign('sha256', Buffer.from(signingInput), {
    key: input.key.privateKey,
    dsaEncoding: 'ieee-p1363'
  }).toString('base64url')
  return { relayToken: `${signingInput}.${signature}`, expiresAt: exp * 1000 }
}
