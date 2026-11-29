import { cleanCloudServiceOrigin } from '../../cloud-service-url'
import { isZotzOrcaCloudHost } from '../zotz-network-policy'

/** Settings → Mobile → Own relay. This computer's signing key lives sealed in main, never here. */
export type ZotzMobileRelayConfig = {
  /** The Worker's https origin (docs/zotz/guias/RELAY-MOVIL.md). */
  url: string
  enabled: boolean
}

/** Why the own relay is not serving, as far as this computer can tell. */
export type ZotzMobileRelayError =
  /** The Worker answered 401: this computer's JWKS is not in its RELAY_JWKS. */
  | 'key_refused'
  | 'unreachable'
  /** The director named a cell on another origin; Zotz only talks to the configured one. */
  | 'cell_origin_mismatch'
  /** The OS cannot seal the signing key, so the relay stays off. */
  | 'no_encryption'

export type ZotzMobileRelayState = {
  /** The origin the relay service runs against; null while off. */
  origin: string | null
  error: ZotzMobileRelayError | null
}

/** Connect asks the Worker first; only a relay that accepts this computer's key is saved. */
export type ZotzMobileRelayCheck =
  | { ok: true; url: string }
  | {
      ok: false
      error: 'bad_url' | 'not_a_relay' | 'unreachable' | 'key_refused' | 'no_encryption'
    }

export const ZOTZ_MOBILE_RELAY_OFF: ZotzMobileRelayState = { origin: null, error: null }

/** The https origin of a relay URL, or null for anything else, including Orca's own hosts. */
export function zotzMobileRelayOrigin(url: string | undefined): string | null {
  const origin = cleanCloudServiceOrigin(url, false)
  return origin && !isZotzOrcaCloudHost(new URL(origin).hostname) ? origin : null
}

export function readZotzMobileRelayConfig(value: unknown): ZotzMobileRelayConfig | null {
  if (typeof value !== 'object' || value === null || !('url' in value)) {
    return null
  }
  const url = typeof value.url === 'string' ? zotzMobileRelayOrigin(value.url) : null
  return url ? { url, enabled: 'enabled' in value && value.enabled === true } : null
}
