import type {
  ZotzMobileRelayCheck,
  ZotzMobileRelayState
} from '../../../shared/zotz/mobile-relay/zotz-mobile-relay-types'

/** Settings → Mobile → Own relay. The signing key never leaves main; only its public JWKS does. */
export type ZotzMobileRelayApi = {
  state: () => Promise<ZotzMobileRelayState>
  onChanged: (callback: (state: ZotzMobileRelayState) => void) => () => void
  /** This computer's public JWKS (created on first use); null when the OS can't seal the key. */
  jwks: () => Promise<{ keys: JsonWebKey[] } | null>
  /** Asks the Worker whether it is a relay that accepts this computer's key. */
  check: (url: string) => Promise<ZotzMobileRelayCheck>
}
