import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import type {
  ZotzMobileRelayConfig,
  ZotzMobileRelayState
} from '../../../../../../shared/zotz/mobile-relay/zotz-mobile-relay-types'
import type { MobileRelayStatusDetail } from '../../../../../../shared/remote-runtime/relay/mobile-relay-status'
import { ZotzOwnRelaySettingView } from './ZotzOwnRelaySetting'

const URL = 'https://zotz-mobile-relay.example.workers.dev'

function stubApi(): void {
  Object.assign(window.api, {
    zotzMobileRelay: {
      state: async () => ({ origin: null, error: null }),
      onChanged: () => () => {},
      jwks: async () => ({ keys: [] }),
      check: async () => ({ ok: true, url: URL })
    }
  })
}

function render(
  value: ZotzMobileRelayConfig | undefined,
  state: ZotzMobileRelayState,
  relay: MobileRelayStatusDetail = { status: 'offline' }
): React.JSX.Element {
  return (
    <SettingsGroup>
      <ZotzOwnRelaySettingView value={value} onChange={() => {}} state={state} relay={relay} />
    </SettingsGroup>
  )
}

export const connect = defineFixture({
  width: 720,
  setup: stubApi,
  render: () => render(undefined, { origin: null, error: null })
})

export const registered = defineFixture({
  width: 720,
  setup: stubApi,
  render: () =>
    render(
      { url: URL, enabled: true },
      { origin: URL, error: null },
      { status: 'registered', cellUrl: URL }
    )
})

export const keyRefused = defineFixture({
  width: 720,
  setup: stubApi,
  render: () => render({ url: URL, enabled: true }, { origin: URL, error: 'key_refused' })
})

export const disconnected = defineFixture({
  width: 720,
  setup: stubApi,
  render: () => render({ url: URL, enabled: false }, { origin: null, error: null })
})
