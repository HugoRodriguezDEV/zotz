import type { OrcaCloudAuthConfig } from '../../orca-profiles/cloud-auth/profile-cloud-auth-config'
import type { RelayAuthContext } from '../../runtime/mobile-cloud-relay/authentication/relay-auth-identity'
import { isZotzOwnRelayRequestAllowed } from '../../../shared/zotz/zotz-network-policy'
import type { ZotzMobileRelayError } from '../../../shared/zotz/mobile-relay/zotz-mobile-relay-types'
import { mintZotzOwnRelayHostJwt, type ZotzOwnRelayHostKey } from './zotz-own-relay-host-key'

const HOST_JWT_TTL_MS = 60 * 60_000
const RELAY_HOST_ID = /^[A-Za-z0-9_-]{16}$/
// One user per relay; hosts differ by relayHostId, so the account stays put across key rotations.
const IDENTITY = { userId: 'zotz', profileId: 'zotz-own-relay', organizationId: '' }

export type ZotzOwnRelayServiceOptions = {
  authConfig: OrcaCloudAuthConfig
  readContext: () => Promise<RelayAuthContext>
  fetch: typeof globalThis.fetch
}

/** What the director's answers say about the relay: null once an assignment lands here. */
export type ZotzOwnRelayReport = (error: ZotzMobileRelayError | null) => void

async function checkAssignment(response: Response, origin: string, report: ZotzOwnRelayReport) {
  if (response.status === 401) {
    report('key_refused')
    return response
  }
  if (!response.ok) {
    return response
  }
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null)
  const cellUrl =
    typeof body === 'object' && body !== null && 'cellUrl' in body ? body.cellUrl : null
  let cellOrigin: string | null = null
  try {
    cellOrigin = typeof cellUrl === 'string' ? new URL(cellUrl).origin : null
  } catch {
    cellOrigin = null
  }
  if (cellOrigin !== origin) {
    // The control socket would follow cellUrl outside fetch; never let it leave the relay's origin.
    report('cell_origin_mismatch')
    return new Response(null, { status: 502 })
  }
  report(null)
  return response
}

/**
 * Upstream's relay service pointed at the owner's relay: no Orca account, the host JWT is signed
 * here, and every relay HTTP call is confined to that one origin by the network policy.
 */
export function zotzOwnRelayServiceOptions(
  origin: string,
  key: ZotzOwnRelayHostKey,
  report: ZotzOwnRelayReport
): ZotzOwnRelayServiceOptions {
  // Answered in-process by the fetch below; nothing is served there.
  const tokenEndpoint = `${origin}/__zotz/host-token`
  const unused = `${origin}/__zotz/no-account`
  const authConfig: OrcaCloudAuthConfig = {
    apiBaseUrl: origin,
    authorizeEndpoint: unused,
    sessionEndpoint: unused,
    refreshEndpoint: unused,
    capabilitiesEndpoint: unused,
    profileEndpoint: unused,
    orgEndpoint: unused,
    logoutEndpoint: unused,
    relayTokenEndpoint: tokenEndpoint,
    connectorTokenEndpoint: unused,
    relayDirectorUrl: origin,
    clientId: 'zotz-own-relay',
    scope: ''
  }
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.href === tokenEndpoint) {
      const body: unknown = JSON.parse(String(init?.body ?? '{}'))
      const relayHostId =
        typeof body === 'object' && body !== null && 'relayHostId' in body ? body.relayHostId : null
      if (typeof relayHostId !== 'string' || !RELAY_HOST_ID.test(relayHostId)) {
        return new Response(null, { status: 400 })
      }
      return Response.json(
        mintZotzOwnRelayHostJwt({
          key,
          userId: IDENTITY.userId,
          profileId: IDENTITY.profileId,
          relayHostId,
          now: Date.now(),
          ttlMs: HOST_JWT_TTL_MS
        })
      )
    }
    if (!isZotzOwnRelayRequestAllowed(url)) {
      throw new Error('zotz_own_relay_origin_refused')
    }
    let response: Response
    try {
      response = await globalThis.fetch(input, init)
    } catch (error) {
      report('unreachable')
      throw error
    }
    return url.pathname === '/v1/assign'
      ? await checkAssignment(response, origin, report)
      : response
  }
  return {
    authConfig,
    readContext: async () => ({
      identity: IDENTITY,
      accessToken: 'zotz-own-relay',
      relayEntitled: true
    }),
    fetch
  }
}
