import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/index'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { getHostSettingOverride } from '../../../../../shared/execution-host/host-setting-overrides'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { lastVerifiedRuntimeStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import {
  ZOTZ_GROUPS_RUNTIME_CAPABILITY,
  type ZotzGroupsListResult,
  type ZotzGroupsSaveParams
} from '../../../../../shared/zotz/groups/zotz-group-sync-contract'
import { notifyZotzLinkPeers, type ZotzLinkContext } from './zotz-link-actions'
import {
  mergeZotzHostGroups,
  projectZotzGroupsForHost,
  type ZotzGroupSyncIdentity
} from './zotz-group-sync'
import { onZotzGroupSyncRequest } from './zotz-group-sync-signal'

const SYNC_MS = 10_000
const RPC_TIMEOUT_MS = 15_000

function basename(path: string): string {
  return path.split(/[\\/]/).findLast(Boolean) ?? path
}

async function ensureDeviceId(): Promise<string> {
  const state = useAppStore.getState()
  const current = state.settings?.zotzDeviceId
  if (current) {
    return current
  }
  const id = createNonSecureContextUuid()
  await state.updateSettings({ zotzDeviceId: id })
  return id
}

/** Paired servers that keep groups, by environment id. */
function useZotzGroupServers(): string[] {
  return useAppStore(
    useShallow((state) =>
      (state.runtimeEnvironments ?? []).flatMap((environment) => {
        const status = lastVerifiedRuntimeStatus(
          state.runtimeStatusByEnvironmentId.get(environment.id)
        )
        return status?.capabilities?.includes(ZOTZ_GROUPS_RUNTIME_CAPABILITY)
          ? [environment.id]
          : []
      })
    )
  )
}

/**
 * Keeps groups that hold a server's conversations in step with that server, so every client paired
 * with it shows the same groups. The newest version of each group wins.
 */
export function useZotzGroupSync(context: ZotzLinkContext): void {
  const servers = useZotzGroupServers()
  const settingsLoaded = useAppStore((s) => s.settings !== null)
  const contextRef = useRef(context)
  useEffect(() => {
    contextRef.current = context
  }, [context])
  useEffect(() => {
    if (!settingsLoaded) {
      return
    }
    let cancelled = false
    let running: Promise<void> | null = null
    let again = false
    const cache: { localName?: string } = {}

    const machineName = async (): Promise<string> => {
      const override = getHostSettingOverride(
        useAppStore.getState().settings,
        LOCAL_EXECUTION_HOST_ID,
        'displayLabel'
      )
      if (override) {
        return override
      }
      if (cache.localName === undefined) {
        const result = await callRuntimeRpc<ZotzGroupsListResult>(
          { kind: 'local' },
          'zotz.groups.list',
          {},
          { timeoutMs: RPC_TIMEOUT_MS }
        )
        cache.localName = result.hostName
        return result.hostName
      }
      return cache.localName
    }

    const syncServer = async (
      target: RuntimeClientTarget,
      identity: ZotzGroupSyncIdentity
    ): Promise<void> => {
      let host = await callRuntimeRpc<ZotzGroupsListResult>(
        target,
        'zotz.groups.list',
        {},
        { timeoutMs: RPC_TIMEOUT_MS }
      )
      for (let round = 0; round < 2 && !cancelled; round += 1) {
        const state = useAppStore.getState()
        const prev = state.settings?.zotzConversationLinks ?? []
        const deleted = state.settings?.zotzDeletedGroups ?? []
        const merged = mergeZotzHostGroups(prev, deleted, host, identity)
        if (JSON.stringify(merged) !== JSON.stringify(prev)) {
          await state.updateSettings({ zotzConversationLinks: merged })
          // The client that made the change told the server's conversations; this one tells its own.
          await notifyZotzLinkPeers(prev, merged, contextRef.current, LOCAL_EXECUTION_HOST_ID)
        }
        const changes: ZotzGroupsSaveParams = projectZotzGroupsForHost(
          merged,
          deleted,
          host,
          identity
        )
        if (changes.groups.length === 0 && changes.deleted.length === 0) {
          return
        }
        host = await callRuntimeRpc<ZotzGroupsListResult>(target, 'zotz.groups.save', changes, {
          timeoutMs: RPC_TIMEOUT_MS
        })
      }
    }

    const syncAll = async (): Promise<void> => {
      const deviceId = await ensureDeviceId()
      const machine = await machineName()
      const describe: ZotzGroupSyncIdentity['describe'] = (member) => {
        const info = contextRef.current.describe(member)
        return {
          shortName: info?.shortName || basename(member.path),
          title: info?.title || basename(member.path)
        }
      }
      // This machine keeps its own groups too: clients paired with it read them from there.
      const hosts: [ExecutionHostId, RuntimeClientTarget][] = [
        [LOCAL_EXECUTION_HOST_ID, { kind: 'local' }],
        ...servers.map((environmentId): [ExecutionHostId, RuntimeClientTarget] => [
          toRuntimeExecutionHostId(environmentId),
          { kind: 'environment', environmentId }
        ])
      ]
      for (const [hostId, target] of hosts) {
        if (cancelled) {
          return
        }
        // One unreachable server must not hold back the others; it catches up on a later tick.
        await syncServer(target, { hostId, deviceId, machine, describe }).catch(() => undefined)
      }
    }

    const run = (): void => {
      if (running) {
        again = true
        return
      }
      running = syncAll()
        .catch(() => undefined)
        .finally(() => {
          running = null
          if (again && !cancelled) {
            again = false
            run()
          }
        })
    }

    const stopInterval = installWindowVisibilityInterval({ run, intervalMs: SYNC_MS })
    const stopSignal = onZotzGroupSyncRequest(run)
    run()
    return () => {
      cancelled = true
      stopInterval()
      stopSignal()
    }
  }, [servers, settingsLoaded])
}
