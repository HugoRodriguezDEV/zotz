import { useState } from 'react'
import { Copy, Radio, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import {
  readZotzMobileRelayConfig,
  type ZotzMobileRelayCheck,
  type ZotzMobileRelayConfig,
  type ZotzMobileRelayError,
  type ZotzMobileRelayState
} from '../../../../../../shared/zotz/mobile-relay/zotz-mobile-relay-types'
import type { MobileRelayStatusDetail } from '../../../../../../shared/remote-runtime/relay/mobile-relay-status'
import { useZotzOwnRelayStatus } from './use-zotz-own-relay'

type CheckError = Extract<ZotzMobileRelayCheck, { ok: false }>['error']

function errorText(error: CheckError | ZotzMobileRelayError, t: Translate): string {
  switch (error) {
    case 'bad_url':
      return t('zotz.mobileRelay.errorBadUrl', 'Use the https:// address of your Worker.')
    case 'not_a_relay':
      return t('zotz.mobileRelay.errorNotRelay', "That address doesn't answer like a Zotz relay.")
    case 'unreachable':
      return t('zotz.mobileRelay.errorUnreachable', "Couldn't reach the relay.")
    case 'key_refused':
      return t(
        'zotz.mobileRelay.errorKeyRefused',
        "The relay refused this computer's key. Put its JWKS in the Worker's RELAY_JWKS secret."
      )
    case 'cell_origin_mismatch':
      return t(
        'zotz.mobileRelay.errorCellOrigin',
        'The relay pointed to another address, so Zotz refused it.'
      )
    case 'no_encryption':
      return t(
        'zotz.mobileRelay.errorNoEncryption',
        "This system can't encrypt the relay key, so the relay stays off."
      )
  }
}

// Outside the component: the React Compiler skips components with try/finally.
async function checkRelay(
  api: NonNullable<typeof window.api.zotzMobileRelay>,
  url: string
): Promise<ZotzMobileRelayCheck> {
  try {
    return await api.check(url.trim())
  } catch {
    return { ok: false, error: 'unreachable' }
  }
}

function statusText(relay: MobileRelayStatusDetail, t: Translate): string {
  switch (relay.status) {
    case 'registered':
      return t('zotz.mobileRelay.statusRegistered', 'Registered')
    case 'connecting':
      return t('zotz.mobileRelay.statusConnecting', 'Connecting…')
    case 'draining':
      return t('zotz.mobileRelay.statusReconnecting', 'Reconnecting…')
    case 'standby':
      return t('zotz.mobileRelay.statusStandby', 'Ready. Connects when a phone needs it.')
    case 'offline':
      return t('zotz.mobileRelay.statusOffline', 'Not connected')
  }
}

export function ZotzOwnRelaySetting(props: {
  value: unknown
  onChange: (next: ZotzMobileRelayConfig | undefined) => void
}): React.JSX.Element | null {
  const status = useZotzOwnRelayStatus()
  return <ZotzOwnRelaySettingView {...props} {...status} />
}

/**
 * Settings → Mobile → Own relay (off by default): the phone reaches this computer through the
 * owner's Cloudflare Worker instead of Orca's relay, with no account (docs/zotz/guias/RELAY-MOVIL.md).
 */
export function ZotzOwnRelaySettingView({
  value,
  onChange,
  state,
  relay
}: {
  value: unknown
  onChange: (next: ZotzMobileRelayConfig | undefined) => void
  state: ZotzMobileRelayState
  relay: MobileRelayStatusDetail
}): React.JSX.Element | null {
  const t = useTranslate()
  const api = window.api?.zotzMobileRelay
  const config = readZotzMobileRelayConfig(value)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!api) {
    return null
  }

  const connect = async (target: string): Promise<void> => {
    setBusy(true)
    setError(null)
    const check = await checkRelay(api, target)
    setBusy(false)
    if (check.ok) {
      onChange({ url: check.url, enabled: true })
      setUrl('')
    } else {
      setError(errorText(check.error, t))
    }
  }

  const copyJwks = async (): Promise<void> => {
    const jwks = await api.jwks().catch(() => null)
    if (!jwks) {
      setError(errorText('no_encryption', t))
      return
    }
    await window.api.ui.writeClipboardText(JSON.stringify(jwks))
    toast.success(t('zotz.mobileRelay.jwksCopied', 'JWKS copied'))
  }

  const serving = config?.enabled === true && state.origin === config.url
  const lineError = config?.enabled ? state.error : null
  const line = !config?.enabled
    ? t('zotz.mobileRelay.statusOff', 'Off')
    : lineError
      ? errorText(lineError, t)
      : serving
        ? statusText(relay, t)
        : t('zotz.mobileRelay.statusStarting', 'Starting…')

  const title = t('zotz.mobileRelay.title', 'Own relay')
  const description = t(
    'zotz.mobileRelay.description',
    'Reach this computer from your phone on any network through your own Cloudflare Worker, without an Orca account. Off by default.'
  )

  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={['relay', 'cloudflare', 'worker', 'jwks', 'cellular', 'datos móviles']}
      className="flex flex-col gap-3 py-4"
    >
      <div className="space-y-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-settings-detail text-muted-foreground">{description}</p>
      </div>

      {config ? (
        <div className="flex items-center gap-3 rounded-md border border-border/60 px-3 py-2">
          <Radio className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-xs">{config.url}</p>
            <p
              role="status"
              className={cn('text-xs', lineError ? 'text-destructive' : 'text-muted-foreground')}
            >
              {line}
            </p>
          </div>
          {config.enabled ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange({ ...config, enabled: false })}
            >
              {t('zotz.mobileRelay.disconnect', 'Disconnect')}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void connect(config.url)}
            >
              {t('zotz.mobileRelay.connect', 'Connect')}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('zotz.mobileRelay.remove', 'Remove relay')}
            title={t('zotz.mobileRelay.remove', 'Remove relay')}
            onClick={() => onChange(undefined)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void connect(url)
          }}
        >
          <Input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={t(
              'zotz.mobileRelay.urlPlaceholder',
              'https://zotz-mobile-relay.<account>.workers.dev'
            )}
            aria-label={t('zotz.mobileRelay.urlLabel', 'Relay URL')}
            aria-invalid={error ? true : undefined}
            variant="code"
            className="h-8 min-w-64 flex-1"
            spellCheck={false}
          />
          <Button type="submit" size="sm" disabled={busy || !url.trim()}>
            {t('zotz.mobileRelay.connect', 'Connect')}
          </Button>
        </form>
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {t(
            'zotz.mobileRelay.jwksHint',
            "This computer's public key goes in the Worker's RELAY_JWKS secret. The private key stays in the system keychain."
          )}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => void copyJwks()}>
          <Copy className="size-3.5" />
          {t('zotz.mobileRelay.copyJwks', 'Copy JWKS')}
        </Button>
      </div>
    </SearchableSetting>
  )
}
