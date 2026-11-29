import { useEffect, useState } from 'react'
import { useAppStore } from '@/store/index'
import {
  readZotzMobileRelayConfig,
  ZOTZ_MOBILE_RELAY_OFF,
  type ZotzMobileRelayState
} from '../../../../../../shared/zotz/mobile-relay/zotz-mobile-relay-types'
import type { MobileRelayStatusDetail } from '../../../../../../shared/remote-runtime/relay/mobile-relay-status'

/** The own relay stands in for an Orca sign-in on the phone pairing's Relay path. */
export function useMobileRelaySignedIn(): boolean {
  const signedIn = useAppStore((s) => s.orcaProfileAuthStatus?.state === 'connected')
  const ownRelayOn = useAppStore(
    (s) => readZotzMobileRelayConfig(s.settings?.zotzMobileRelay)?.enabled === true
  )
  return signedIn || ownRelayOn
}

/** Main's view of the own relay plus upstream's relay status (registered, connecting…). */
export function useZotzOwnRelayStatus(): {
  state: ZotzMobileRelayState
  relay: MobileRelayStatusDetail
} {
  const [state, setState] = useState<ZotzMobileRelayState>(ZOTZ_MOBILE_RELAY_OFF)
  const [relay, setRelay] = useState<MobileRelayStatusDetail>({ status: 'offline' })

  useEffect(() => {
    const api = window.api?.zotzMobileRelay
    if (!api) {
      return
    }
    void api.state().then(setState, () => undefined)
    return api.onChanged(setState)
  }, [])

  useEffect(() => {
    const mobile = window.api?.mobile
    if (!mobile?.getRelayStatus) {
      return
    }
    let received = false
    const stop = mobile.onRelayStatusChanged((detail) => {
      received = true
      setRelay(detail)
    })
    void mobile.getRelayStatus().then(
      (detail) => (received ? undefined : setRelay(detail)),
      () => undefined
    )
    return stop
  }, [])

  return { state, relay }
}
