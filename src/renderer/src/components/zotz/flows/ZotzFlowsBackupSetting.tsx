import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { SearchableSetting } from '../../settings/section-layout/SearchableSetting'
import type {
  ZotzFlowsBackupRestoreResult,
  ZotzFlowsBackupStatusResult,
  ZotzFlowsBackupSyncResult
} from '../../../../../shared/rpc-contract/zotz/zotz-flows-params'
import {
  zotzFlowsBackupRemoteUrl,
  type ZotzFlowsBackupStatus
} from '../../../../../shared/zotz/flows/zotz-flow-git-backup'

const LOCAL = { kind: 'local' } as const

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Runs one settings action; resolves to its error message, or null when it worked. */
async function runBackupAction(work: () => Promise<unknown>): Promise<string | null> {
  try {
    await work()
    return null
  } catch (failure) {
    return message(failure)
  }
}

/**
 * Settings → Tasks: back up this machine's flows to a GitHub repo and follow its newer copies
 * (SPEC-flows §7.1). Configured per machine, like the flows themselves.
 */
export function ZotzFlowsBackupSetting(): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [status, setStatus] = useState<ZotzFlowsBackupStatus | null>(null)
  const [repo, setRepo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(() => {
    callRuntimeRpc<ZotzFlowsBackupStatusResult>(LOCAL, 'zotz.flows.backupStatus', {}).then(
      (result) => {
        setStatus(result.status)
        setRepo((current) => current || result.status.repo || '')
      },
      () => setStatus(null)
    )
  }, [])
  useEffect(refresh, [refresh])

  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError(null)
    setError(await runBackupAction(work))
    setBusy(false)
    refresh()
  }
  const configure = (enabled: boolean): Promise<void> =>
    act(() => callRuntimeRpc(LOCAL, 'zotz.flows.backupConfigure', { repo: repo.trim(), enabled }))
  const syncNow = (): Promise<void> =>
    act(() => callRuntimeRpc<ZotzFlowsBackupSyncResult>(LOCAL, 'zotz.flows.backupSync', {}))
  const restoreAll = (): Promise<void> =>
    act(() => callRuntimeRpc<ZotzFlowsBackupRestoreResult>(LOCAL, 'zotz.flows.backupRestore', {}))

  const enabled = status !== null && status.state !== 'off'
  const validRepo = zotzFlowsBackupRemoteUrl(repo) !== null
  const title = t('zotz.flowsBackup.title', 'Back up flows to GitHub')
  const description = t(
    'zotz.flowsBackup.description',
    "One file per flow in a repo you own. Changes made here are pushed; a newer copy pushed from another machine replaces this one's. Flows only in the repo are never turned on by themselves."
  )
  const stateText =
    status?.state === 'failing'
      ? t('zotz.flowsBackup.failing', 'Not syncing: {{error}}', { error: status.error ?? '—' })
      : status?.state === 'syncing'
        ? t('zotz.flowsBackup.syncing', 'Syncing…')
        : status?.lastSyncAt
          ? t('zotz.flowsBackup.synced', 'Synced {{time}}', {
              time: new Date(status.lastSyncAt).toLocaleString(locale)
            })
          : t('zotz.flowsBackup.notYet', 'Not synced yet')

  return (
    <SearchableSetting
      id="zotz-flows-backup"
      title={title}
      description={description}
      keywords={['flows', 'github', 'backup', 'respaldo', 'sync']}
      className="flex flex-col gap-3 py-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <Switch
          checked={enabled}
          disabled={busy || status === null || (!enabled && !validRepo)}
          aria-label={title}
          onCheckedChange={(next) => void configure(next)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={repo}
          onChange={(event) => setRepo(event.target.value)}
          placeholder={t('zotz.flowsBackup.repoPlaceholder', 'owner/zotz-flows')}
          aria-label={t('zotz.flowsBackup.repo', 'Repository')}
          className="h-8 min-w-64 flex-1"
        />
        {enabled ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void syncNow()}
          >
            {t('zotz.flowsBackup.syncNow', 'Sync now')}
          </Button>
        ) : null}
      </div>
      {enabled ? (
        <p
          className={
            status?.state === 'failing'
              ? 'text-xs text-destructive'
              : 'text-xs text-muted-foreground'
          }
        >
          {stateText}
        </p>
      ) : null}
      {enabled && status && status.available.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 px-3 py-2">
          <p className="min-w-0 text-xs text-muted-foreground">
            {t(
              'zotz.flowsBackup.available',
              'In the repo but not here: {{names}}. Restored flows start turned off.',
              { names: status.available.map((entry) => entry.name).join(', ') }
            )}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void restoreAll()}
          >
            {t('zotz.flowsBackup.restore', 'Restore')}
          </Button>
        </div>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </SearchableSetting>
  )
}
