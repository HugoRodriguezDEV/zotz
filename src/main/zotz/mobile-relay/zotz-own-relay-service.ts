import { join } from 'node:path'
import type { OrcaCloudAuthConfig } from '../../orca-profiles/cloud-auth/profile-cloud-auth-config'
import type { RelayAuthContext } from '../../runtime/mobile-cloud-relay/authentication/relay-auth-identity'
import { cleanCloudServiceOrigin } from '../../../shared/cloud-service-url'
import { isZotzOrcaCloudHost } from '../../../shared/zotz/zotz-network-policy'
import { loadOrCreateZotzOwnRelayHostKey, mintZotzOwnRelayHostJwt } from './zotz-own-relay-host-key'

const HOST_JWT_TTL_MS = 60 * 60_000
const RELAY_HOST_ID = /^[A-Za-z0-9_-]{16}$/

export type ZotzOwnRelayServiceOptions = {
  authConfig: OrcaCloudAuthConfig
  readContext: () => Promise<RelayAuthContext>
  fetch: typeof globalThis.fetch
}

export type ZotzOwnRelayConfig = { origin: string; keyFile: string }

// Fase 0 reads env vars; the settings switch comes later (docs/zotz/specs/SPEC-relay-propio.md).
export function readZotzOwnRelayConfig(
  userDataPath: string,
  env: NodeJS.ProcessEnv = process.env
): ZotzOwnRelayConfig | null {
  const origin = cleanCloudServiceOrigin(env.ZOTZ_OWN_RELAY_URL, false)
  if (!origin || isZotzOrcaCloudHost(new URL(origin).hostname)) {
    return null
  }
  const keyFile =
    env.ZOTZ_OWN_RELAY_KEY_FILE?.trim() || join(userDataPath, 'zotz-own-relay', 'host-key.json')
  return { origin, keyFile }
}

/**
 * Upstream's relay service pointed at the owner's relay: no Orca account, the host JWT is signed
 * here, and every relay HTTP call is confined to that one origin.
 */
export function zotzOwnRelayServiceOptions(
  userDataPath: string,
  env: NodeJS.ProcessEnv = process.env
): ZotzOwnRelayServiceOptions | null {
  const config = readZotzOwnRelayConfig(userDataPath, env)
  if (!config) {
    return null
  }
  const key = loadOrCreateZotzOwnRelayHostKey(config.keyFile)
  const identity = {
    userId: `zotz-${key.kid.slice(0, 16)}`,
    profileId: 'zotz-own-relay',
    organizationId: ''
  }
  // Answered in-process by the fetch below; nothing is served there.
  const tokenEndpoint = `${config.origin}/__zotz/host-token`
  const unused = `${config.origin}/__zotz/no-account`
  const authConfig: OrcaCloudAuthConfig = {
    apiBaseUrl: config.origin,
    authorizeEndpoint: unused,
    sessionEndpoint: unused,
    refreshEndpoint: unused,
    capabilitiesEndpoint: unused,
    profileEndpoint: unused,
    orgEndpoint: unused,
    logoutEndpoint: unused,
    relayTokenEndpoint: tokenEndpoint,
    connectorTokenEndpoint: unused,
    relayDirectorUrl: config.origin,
    clientId: 'zotz-own-relay',
    scope: ''
  }
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.href === tokenEndpoint) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { relayHostId?: unknown }
      if (typeof body.relayHostId !== 'string' || !RELAY_HOST_ID.test(body.relayHostId)) {
        return new Response(null, { status: 400 })
      }
      return Response.json(
        mintZotzOwnRelayHostJwt({
          key,
          userId: identity.userId,
          profileId: identity.profileId,
          relayHostId: body.relayHostId,
          now: Date.now(),
          ttlMs: HOST_JWT_TTL_MS
        })
      )
    }
    if (url.origin !== config.origin) {
      throw new Error('zotz_own_relay_origin_refused')
    }
    return await globalThis.fetch(input, init)
  }
  console.info(`[zotz] Mobile relay uses the own relay at ${config.origin}`)
  return {
    authConfig,
    readContext: async () => ({ identity, accessToken: 'zotz-own-relay', relayEntitled: true }),
    fetch
  }
}
