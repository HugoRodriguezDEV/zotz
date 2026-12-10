import { createHash, randomBytes } from 'node:crypto'
import {
  ZotzFlowDraftSchema,
  type ZotzFlow,
  type ZotzFlowDraft
} from '../../../shared/zotz/flows/zotz-flow-contract'
import {
  fillZotzFlowWebhookTokens,
  parseZotzFlowBackupEnvelope,
  planZotzFlowSync,
  stableZotzJson,
  zotzFlowBackupContent,
  zotzFlowBackupFile,
  ZOTZ_FLOWS_BACKUP_CONFLICTS_DIR,
  ZOTZ_FLOWS_BACKUP_DIR,
  ZOTZ_FLOWS_BACKUP_SUFFIX,
  type ZotzFlowsBackupReport
} from '../../../shared/zotz/flows/zotz-flow-git-backup'
import type { ZotzFlowStore } from './zotz-flow-store'
import type { ZotzFlowsGitRepo } from './zotz-flow-git-repo'

/** What both sides agreed on at the last good sync, kept in `zotz-flows-sync.json`. */
export type ZotzFlowSyncState = {
  repo: string | null
  synced: Record<string, string>
  detached: Record<string, string>
  /** Deleted on this machine and not yet removed from the repo. */
  deleted: string[]
}

export type ZotzRepoFlow = {
  path: string
  text: string
  updatedAt: number
  draft: ZotzFlowDraft
  hash: string
}

export function zotzFlowContentHash(draft: ZotzFlowDraft): string {
  return createHash('sha256')
    .update(stableZotzJson(zotzFlowBackupContent(draft)))
    .digest('hex')
}

function webhookTokens(flow: ZotzFlow | null): (triggerId: string) => string | undefined {
  return (triggerId) => {
    const trigger = flow?.triggers.find((entry) => entry.id === triggerId)
    return trigger?.kind === 'webhook' ? trigger.token : undefined
  }
}

function fileName(slug: string, id: string, taken: (path: string) => boolean): string {
  const plain = `${ZOTZ_FLOWS_BACKUP_DIR}/${slug}${ZOTZ_FLOWS_BACKUP_SUFFIX}`
  if (!taken(plain)) {
    return plain
  }
  const short = id.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'flow'
  return `${ZOTZ_FLOWS_BACKUP_DIR}/${slug}-${short}${ZOTZ_FLOWS_BACKUP_SUFFIX}`
}

/** Flow files of the clone by flow id; unreadable files are skipped, never fatal. */
export async function readZotzRepoFlows(
  repo: ZotzFlowsGitRepo,
  store: ZotzFlowStore
): Promise<Map<string, ZotzRepoFlow>> {
  const flows = new Map<string, ZotzRepoFlow>()
  for (const [path, text] of await repo.readFlowFiles()) {
    let envelope: ReturnType<typeof parseZotzFlowBackupEnvelope> = null
    try {
      envelope = parseZotzFlowBackupEnvelope(JSON.parse(text))
    } catch {
      envelope = null
    }
    const id = typeof envelope?.flow.id === 'string' ? envelope.flow.id : null
    const parsed =
      envelope && id
        ? ZotzFlowDraftSchema.safeParse(
            fillZotzFlowWebhookTokens(envelope.flow, webhookTokens(store.getFlow(id)), () =>
              randomBytes(24).toString('hex')
            )
          )
        : null
    if (!envelope || !id || !parsed?.success) {
      console.warn(`[zotz-flows] backup file ${path} is not a valid flow; skipped`)
      continue
    }
    const kept = flows.get(id)
    if (!kept || kept.updatedAt < envelope.updatedAt) {
      flows.set(id, {
        path,
        text,
        updatedAt: envelope.updatedAt,
        draft: parsed.data,
        hash: zotzFlowContentHash(parsed.data)
      })
    }
  }
  return flows
}

export type ZotzFlowSyncPassResult = {
  /** Hashes to record once the push lands. */
  pendingSynced: Record<string, string>
  /** Ids whose repo file is removed once the push lands. */
  pendingForget: string[]
}

/**
 * Applies `planZotzFlowSync` to every flow: writes repo files to push, applies newer repo copies to
 * the store, and records in `state` what is already true on both sides.
 */
export async function runZotzFlowSyncPass(input: {
  store: ZotzFlowStore
  repo: ZotzFlowsGitRepo
  repoFlows: ReadonlyMap<string, ZotzRepoFlow>
  state: ZotzFlowSyncState
  report: ZotzFlowsBackupReport
  now: number
}): Promise<ZotzFlowSyncPassResult> {
  const { store, repo, repoFlows, state, report } = input
  const usedPaths = new Set([...repoFlows.values()].map((entry) => entry.path))
  const result: ZotzFlowSyncPassResult = { pendingSynced: {}, pendingForget: [] }
  const stamp = new Date(input.now).toISOString().replace(/[:.]/g, '-')

  const writeLocal = async (flow: ZotzFlow, previousPath: string | null): Promise<void> => {
    const path =
      previousPath && previousPath.endsWith(`/${flow.slug}${ZOTZ_FLOWS_BACKUP_SUFFIX}`)
        ? previousPath
        : fileName(flow.slug, flow.id, (candidate) => usedPaths.has(candidate))
    if (previousPath && previousPath !== path) {
      await repo.remove(previousPath)
    }
    usedPaths.add(path)
    await repo.write(path, stableZotzJson(zotzFlowBackupFile(flow)))
  }
  const keepConflict = (slug: string, text: string): Promise<void> =>
    repo.write(
      `${ZOTZ_FLOWS_BACKUP_CONFLICTS_DIR}/${slug}.${stamp}${ZOTZ_FLOWS_BACKUP_SUFFIX}`,
      text
    )
  // Machine state (`hostId`, `enabled`, its own tokens) stays; the shared content comes in.
  const applyRepo = (local: ZotzFlow, entry: ZotzRepoFlow): void =>
    store.putFlowFromBackup({
      ...entry.draft,
      hostId: local.hostId,
      enabled: local.enabled,
      createdAt: local.createdAt,
      updatedAt: Math.max(entry.updatedAt, local.updatedAt + 1)
    })

  const ids = new Set([
    ...store.listFlows().map((flow) => flow.id),
    ...repoFlows.keys(),
    ...Object.keys(state.synced),
    ...Object.keys(state.detached)
  ])
  for (const id of ids) {
    const local = store.getFlow(id)
    const entry = repoFlows.get(id) ?? null
    const action = planZotzFlowSync({
      id,
      local: local
        ? { hash: zotzFlowContentHash(local), updatedAt: local.updatedAt, name: local.name }
        : null,
      repo: entry ? { hash: entry.hash, updatedAt: entry.updatedAt, name: entry.draft.name } : null,
      synced: state.synced[id] ?? null,
      detached: state.detached[id] ?? null,
      deletedHere: state.deleted.includes(id)
    })
    if (action.kind === 'in_sync') {
      state.synced[id] = action.hash
    } else if (action.kind === 'push' && local) {
      await writeLocal(local, entry?.path ?? null)
      delete state.detached[id]
      result.pendingSynced[id] = action.hash
      report.pushed.push(local.name)
    } else if (action.kind === 'pull' && local && entry) {
      applyRepo(local, entry)
      state.synced[id] = action.hash
      report.pulled.push(entry.draft.name)
    } else if (action.kind === 'conflict' && local && entry) {
      if (action.winner === 'local') {
        await keepConflict(local.slug, entry.text)
        await writeLocal(local, entry.path)
        result.pendingSynced[id] = action.hash
      } else {
        await keepConflict(local.slug, stableZotzJson(zotzFlowBackupFile(local)))
        applyRepo(local, entry)
        state.synced[id] = action.hash
      }
      report.conflicts.push(local.name)
    } else if (action.kind === 'delete_remote' && entry) {
      await repo.remove(entry.path)
      result.pendingForget.push(id)
      report.pushed.push(entry.draft.name)
    } else if (action.kind === 'detach' && local) {
      delete state.synced[id]
      state.detached[id] = action.hash
      report.detached.push(local.name)
    } else if (action.kind === 'available' || action.kind === 'forget') {
      delete state.synced[id]
      delete state.detached[id]
    }
  }
  return result
}
