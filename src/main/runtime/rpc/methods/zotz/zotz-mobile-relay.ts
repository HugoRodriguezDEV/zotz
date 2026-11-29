import { defineMethod } from '../../core'
import { ZotzMobileRelayJwksParams } from '../../../../../shared/rpc-contract/zotz/zotz-mobile-relay-params'
import { getZotzOwnRelayJwks } from '../../../../zotz/mobile-relay/zotz-own-relay-controller'

/** `zotz mobile-relay jwks`: this computer's public key for the Worker's RELAY_JWKS, never the private half. */
export const ZOTZ_MOBILE_RELAY_JWKS_METHOD = defineMethod({
  name: 'zotz.mobileRelay.jwks',
  permission: 'pairing-admin',
  params: ZotzMobileRelayJwksParams,
  handler: async () => ({ jwks: await getZotzOwnRelayJwks() })
})

export const ZOTZ_MOBILE_RELAY_METHODS = [ZOTZ_MOBILE_RELAY_JWKS_METHOD] as const
