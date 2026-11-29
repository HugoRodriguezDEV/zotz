import { join } from 'node:path'
import { ipcMain } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import { sendToTrustedUIRenderer } from '../../ipc/ui'
import { setZotzOwnRelayOrigin } from '../../../shared/zotz/zotz-network-policy'
import {
  readZotzMobileRelayConfig,
  zotzMobileRelayOrigin,
  ZOTZ_MOBILE_RELAY_OFF,
  type ZotzMobileRelayCheck,
  type ZotzMobileRelayError,
  type ZotzMobileRelayState
} from '../../../shared/zotz/mobile-relay/zotz-mobile-relay-types'
import { ZotzTaskSecretFile } from '../tasks/zotz-task-secret-file'
import { isZotzTaskWindowRenderer } from '../tasks/zotz-task-ipc-sender'
import {
  loadOrCreateZotzOwnRelayHostKey,
  mintZotzOwnRelayHostJwt,
  zotzOwnRelayJwks,
  type ZotzOwnRelayHostKey
} from './zotz-own-relay-host-key'
import {
  zotzOwnRelayServiceOptions,
  type ZotzOwnRelayServiceOptions
} from './zotz-own-relay-service'

const SECRETS_FILE = 'zotz-mobile-relay-secrets.json'
const CHECK_TIMEOUT_MS = 8000
const CHANNELS = ['zotzMobileRelay:state', 'zotzMobileRelay:jwks', 'zotzMobileRelay:check'] as const

let secrets: ZotzTaskSecretFile | null = null
let keyLoad: Promise<ZotzOwnRelayHostKey | null> | null = null
let serviceOptions: ZotzOwnRelayServiceOptions | null = null
let relayState: ZotzMobileRelayState = ZOTZ_MOBILE_RELAY_OFF

function hostKey(): Promise<ZotzOwnRelayHostKey | null> {
  if (!secrets) {
    return Promise.resolve(null)
  }
  keyLoad ??= loadOrCreateZotzOwnRelayHostKey(secrets).then((key) => {
    // The OS may be able to seal it later (keychain unlocked): ask again next time.
    keyLoad = key ? keyLoad : null
    return key
  })
  return keyLoad
}

function publish(next: ZotzMobileRelayState): void {
  relayState = next
  sendToTrustedUIRenderer('zotzMobileRelay:changed', relayState)
}

/** Upstream's relay service options while the own relay is on (read when it builds the service). */
export function currentZotzOwnRelayServiceOptions(): ZotzOwnRelayServiceOptions | null {
  return serviceOptions
}

/** This computer's public JWKS for the Worker's RELAY_JWKS; null when the OS can't seal the key. */
export async function getZotzOwnRelayJwks(): Promise<{ keys: JsonWebKey[] } | null> {
  const key = await hostKey()
  return key ? zotzOwnRelayJwks(key) : null
}

/**
 * Asks the Worker before saving: /health says it is a relay; a host token sent with an empty body
 * says whether this key is in RELAY_JWKS (the director checks the token first, then answers 400
 * for the body), without assigning anything.
 */
async function checkZotzOwnRelay(url: string): Promise<ZotzMobileRelayCheck> {
  const origin = zotzMobileRelayOrigin(url)
  if (!origin) {
    return { ok: false, error: 'bad_url' }
  }
  const key = await hostKey()
  if (!key) {
    return { ok: false, error: 'no_encryption' }
  }
  try {
    const health = await fetch(`${origin}/health`, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    })
    const body = (await health.json().catch(() => null)) as Record<string, unknown> | null
    if (!health.ok || body?.ok !== true || !('connectionCapacityProtocol' in body)) {
      return { ok: false, error: 'not_a_relay' }
    }
    const { relayToken } = mintZotzOwnRelayHostJwt({
      key,
      userId: 'zotz-check',
      profileId: 'zotz-check',
      relayHostId: 'zotzcheck0000000',
      now: Date.now(),
      ttlMs: 60_000
    })
    const probe = await fetch(`${origin}/v1/assign`, {
      method: 'POST',
      headers: { authorization: `Bearer ${relayToken}`, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    })
    if (probe.status === 401) {
      return { ok: false, error: 'key_refused' }
    }
    return probe.status === 400 ? { ok: true, url: origin } : { ok: false, error: 'not_a_relay' }
  } catch {
    return { ok: false, error: 'unreachable' }
  }
}

/**
 * Settings → Mobile → Own relay (off by default). Each change of origin or switch rebuilds
 * upstream's relay service through `onServiceChanged`; off closes the relay origin again.
 */
export function startZotzOwnRelay(input: {
  store: Pick<Store, 'getSettings' | 'onSettingsChanged'>
  userDataPath: string
  onServiceChanged: () => void
}): () => void {
  secrets = new ZotzTaskSecretFile(join(input.userDataPath, SECRETS_FILE))
  let appliedOrigin: string | null = null
  let queue: Promise<void> = Promise.resolve()
  const apply = (): void => {
    queue = queue
      .then(async () => {
        const config = readZotzMobileRelayConfig(input.store.getSettings().zotzMobileRelay)
        const origin = config?.enabled ? config.url : null
        if (origin === appliedOrigin) {
          return
        }
        appliedOrigin = origin
        const key = origin ? await hostKey() : null
        const serving = key ? origin : null
        const report = (error: ZotzMobileRelayError | null): void => {
          if (relayState.origin === serving && relayState.error !== error) {
            publish({ origin: serving, error })
          }
        }
        setZotzOwnRelayOrigin(serving)
        serviceOptions = serving && key ? zotzOwnRelayServiceOptions(serving, key, report) : null
        publish({ origin: serving, error: origin && !key ? 'no_encryption' : null })
        if (serving) {
          console.info(`[zotz] Mobile relay uses the own relay at ${serving}`)
        }
        input.onServiceChanged()
      })
      .catch((error: unknown) => console.warn('[zotz] Own mobile relay:', error))
  }

  ipcMain.handle('zotzMobileRelay:state', () => relayState)
  ipcMain.handle('zotzMobileRelay:jwks', async (event) =>
    isZotzTaskWindowRenderer(event) ? await getZotzOwnRelayJwks() : null
  )
  ipcMain.handle('zotzMobileRelay:check', async (event, url: unknown) =>
    isZotzTaskWindowRenderer(event) && typeof url === 'string' && url.length <= 2048
      ? await checkZotzOwnRelay(url)
      : { ok: false, error: 'bad_url' }
  )
  const stopSettings = input.store.onSettingsChanged((updates) => {
    if ('zotzMobileRelay' in updates) {
      apply()
    }
  })
  apply()
  return () => {
    stopSettings()
    setZotzOwnRelayOrigin(null)
    serviceOptions = null
    for (const channel of CHANNELS) {
      ipcMain.removeHandler(channel)
    }
  }
}
