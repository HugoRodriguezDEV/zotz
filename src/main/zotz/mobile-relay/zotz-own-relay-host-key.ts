import {
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  sign,
  type JsonWebKey,
  type KeyObject
} from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import { ZotzTaskSecretFile } from '../tasks/zotz-task-secret-file'

// Must match the Worker's RELAY_JWT_AUDIENCE (cloud/apps/zotz-mobile-relay/wrangler.jsonc).
const RELAY_JWT_AUDIENCE = 'orca-relay'
const SECRET_ID = 'host-key'
const SECRETS_FILE = 'zotz-mobile-relay-secrets.json'
const PrivateEcJwkSchema = z.object({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string(),
  y: z.string(),
  d: z.string()
})

export type ZotzOwnRelayHostKey = {
  kid: string
  privateKey: KeyObject
  publicJwk: JsonWebKey & { kid: string }
}

function hostKeyFrom(privateJwk: JsonWebKey): ZotzOwnRelayHostKey {
  const privateKey = createPrivateKey({ key: privateJwk, format: 'jwk' })
  const { kty, crv, x, y } = privateKey.export({ format: 'jwk' })
  // RFC 7638 thumbprint: a stable kid, so the JWKS can list several desktops.
  const kid = createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('base64url')
  return { kid, privateKey, publicJwk: { kty, crv, x, y, kid, alg: 'ES256', use: 'sig' } }
}

/**
 * This desktop's ES256 key for the own relay, sealed with the OS secret store; the Worker's
 * RELAY_JWKS lists its public half. Null when the OS can't seal or open it; never kept in clear.
 */
export async function loadOrCreateZotzOwnRelayHostKey(
  secrets: Pick<ZotzTaskSecretFile, 'has' | 'read' | 'set'>
): Promise<ZotzOwnRelayHostKey | null> {
  if (await secrets.has(SECRET_ID)) {
    // A sealed key that won't open (locked keychain) is kept: a new one would need a new RELAY_JWKS.
    const saved = await secrets.read(SECRET_ID)
    return saved ? hostKeyFrom(PrivateEcJwkSchema.parse(JSON.parse(saved))) : null
  }
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const privateJwk = privateKey.export({ format: 'jwk' })
  return (await secrets.set(SECRET_ID, JSON.stringify(privateJwk))) ? hostKeyFrom(privateJwk) : null
}

export function zotzOwnRelayJwks(key: ZotzOwnRelayHostKey): { keys: JsonWebKey[] } {
  return { keys: [key.publicJwk] }
}

// Electron-free on purpose: the runtime RPC (`zotz mobile-relay jwks`) reads the key from here.
let secrets: ZotzTaskSecretFile | null = null
let keyLoad: Promise<ZotzOwnRelayHostKey | null> | null = null

export function bindZotzOwnRelayHostKeyFile(userDataPath: string): void {
  secrets = new ZotzTaskSecretFile(join(userDataPath, SECRETS_FILE))
  keyLoad = null
}

/** The bound profile's key, created once; asks again after a null (keychain unlocked later). */
export function zotzOwnRelayHostKey(): Promise<ZotzOwnRelayHostKey | null> {
  if (!secrets) {
    return Promise.resolve(null)
  }
  if (!keyLoad) {
    const load: Promise<ZotzOwnRelayHostKey | null> = loadOrCreateZotzOwnRelayHostKey(secrets).then(
      (key) => {
        if (!key && keyLoad === load) {
          keyLoad = null
        }
        return key
      }
    )
    keyLoad = load
  }
  return keyLoad
}

/** This computer's public JWKS for the Worker's RELAY_JWKS; null when the OS can't seal the key. */
export async function getZotzOwnRelayJwks(): Promise<{ keys: JsonWebKey[] } | null> {
  const key = await zotzOwnRelayHostKey()
  return key ? zotzOwnRelayJwks(key) : null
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
