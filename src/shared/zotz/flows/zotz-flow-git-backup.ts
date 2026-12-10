import { z } from 'zod'
import { ZOTZ_FLOW_SCHEMA, type ZotzFlow, type ZotzFlowDraft } from './zotz-flow-contract'

/** Settings → Flows: the GitHub repo that backs up and shares this machine's flows (SPEC-flows §7.1). */
export type ZotzFlowsGitBackupConfig = {
  enabled: boolean
  /** `owner/name` on GitHub, or any git URL (https or ssh). */
  repo: string
}

const OWNER_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

export function readZotzFlowsGitBackupConfig(value: unknown): ZotzFlowsGitBackupConfig | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const record = value as Record<string, unknown>
  const repo = typeof record.repo === 'string' ? record.repo.trim() : ''
  if (!zotzFlowsBackupRemoteUrl(repo)) {
    return null
  }
  return { enabled: record.enabled === true, repo }
}

/** Clone URL for `owner/name` or a full git URL; null when it is neither. */
export function zotzFlowsBackupRemoteUrl(repo: string): string | null {
  const trimmed = repo.trim()
  if (OWNER_NAME.test(trimmed)) {
    return `https://github.com/${trimmed.replace(/\.git$/, '')}.git`
  }
  return /^(https:\/\/|ssh:\/\/|git@)[^\s]+$/.test(trimmed) ? trimmed : null
}

export type ZotzFlowsBackupState = 'off' | 'idle' | 'syncing' | 'ok' | 'failing'

export type ZotzFlowsBackupAvailable = { id: string; name: string; slug: string }

export type ZotzFlowsBackupStatus = {
  state: ZotzFlowsBackupState
  repo: string | null
  lastSyncAt: number | null
  error: string | null
  /** Flows in the repo this machine does not have; `zotz flows restore` brings them in, off. */
  available: ZotzFlowsBackupAvailable[]
}

export type ZotzFlowsBackupReport = {
  /** Flow names updated here from the repo. */
  pulled: string[]
  /** Flow names written to the repo (new, changed or removed). */
  pushed: string[]
  /** Flow names where both sides changed; the loser is kept under `conflicts/`. */
  conflicts: string[]
  /** Flow names deleted in the repo that stay here without backup. */
  detached: string[]
}

/** Files inside the repo: one per flow, plus losers of a conflict. */
export const ZOTZ_FLOWS_BACKUP_DIR = 'flows'
export const ZOTZ_FLOWS_BACKUP_CONFLICTS_DIR = 'conflicts'
export const ZOTZ_FLOWS_BACKUP_SUFFIX = '.zotz-flow.json'

/**
 * A flow as a backup file. It is an import-ready `zotz-flow/v1` export plus `updatedAt`, without
 * the machine's own state: `hostId` and `enabled` are written as `local`/off and ignored on sync,
 * and webhook tokens are left out (each machine keeps or generates its own).
 */
export type ZotzFlowBackupFile = {
  schema: typeof ZOTZ_FLOW_SCHEMA
  updatedAt: number
  flow: Record<string, unknown>
}

const BackupEnvelopeSchema = z.object({
  schema: z.literal(ZOTZ_FLOW_SCHEMA),
  updatedAt: z.number().finite().optional(),
  flow: z.record(z.string(), z.unknown())
})

export function parseZotzFlowBackupEnvelope(
  value: unknown
): { updatedAt: number; flow: Record<string, unknown> } | null {
  const parsed = BackupEnvelopeSchema.safeParse(value)
  return parsed.success ? { updatedAt: parsed.data.updatedAt ?? 0, flow: parsed.data.flow } : null
}

function withoutWebhookTokens(triggers: ZotzFlowDraft['triggers']): Record<string, unknown>[] {
  return triggers.map((trigger) => {
    if (trigger.kind !== 'webhook') {
      return trigger
    }
    const { token: _token, ...rest } = trigger
    return rest
  })
}

/** The shared part of a flow: what the backup compares and writes. */
export function zotzFlowBackupContent(flow: ZotzFlowDraft): Record<string, unknown> {
  const {
    hostId: _hostId,
    enabled: _enabled,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...rest
  } = flow as ZotzFlowDraft & Partial<Pick<ZotzFlow, 'createdAt' | 'updatedAt'>>
  return { ...rest, triggers: withoutWebhookTokens(flow.triggers) }
}

export function zotzFlowBackupFile(flow: ZotzFlow): ZotzFlowBackupFile {
  return {
    schema: ZOTZ_FLOW_SCHEMA,
    updatedAt: flow.updatedAt,
    flow: { ...zotzFlowBackupContent(flow), hostId: 'local', enabled: false }
  }
}

/** JSON with object keys sorted at every level, so the same flow always writes the same bytes. */
export function stableZotzJson(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys)
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .filter((key) => record[key] !== undefined)
        .map((key) => [key, sortKeys(record[key])])
    )
  }
  return value
}

/**
 * Fills the webhook tokens a backup file or a hand-written flow leaves out: the local flow's token
 * for the same trigger when there is one, otherwise a new one. Runs before schema parsing.
 */
export function fillZotzFlowWebhookTokens(
  flow: Record<string, unknown>,
  existingToken: (triggerId: string) => string | undefined,
  newToken: () => string
): Record<string, unknown> {
  if (!Array.isArray(flow.triggers)) {
    return flow
  }
  const triggers = flow.triggers.map((trigger: unknown) => {
    if (!trigger || typeof trigger !== 'object') {
      return trigger
    }
    const record = trigger as Record<string, unknown>
    if (record.kind !== 'webhook' || typeof record.token === 'string') {
      return record
    }
    const id = typeof record.id === 'string' ? record.id : ''
    return { ...record, token: existingToken(id) ?? newToken() }
  })
  return { ...flow, triggers }
}

// ---------- Sync plan ----------

/** One flow as each side sees it; `hash` is of `zotzFlowBackupContent`. */
export type ZotzFlowSyncSide = { hash: string; updatedAt: number; name: string }

export type ZotzFlowSyncInput = {
  id: string
  local: ZotzFlowSyncSide | null
  repo: ZotzFlowSyncSide | null
  /** Hash both sides agreed on at the last good sync. */
  synced: string | null
  /** Hash of a local flow whose repo file was deleted elsewhere; it stays unbacked until edited. */
  detached: string | null
  /** The user deleted it on this machine since the last good sync. */
  deletedHere: boolean
}

export type ZotzFlowSyncAction =
  | { kind: 'none' }
  /** Both sides hold `hash`: remember it. */
  | { kind: 'in_sync'; hash: string }
  | { kind: 'push'; hash: string }
  | { kind: 'pull'; hash: string }
  /** Both changed: the newer side wins, the other is kept as a conflict copy. */
  | { kind: 'conflict'; winner: 'local' | 'repo'; hash: string }
  | { kind: 'delete_remote' }
  | { kind: 'detach'; hash: string }
  /** In the repo only and not deleted here: offered by `restore`, never imported on its own. */
  | { kind: 'available' }
  | { kind: 'forget' }

/**
 * Decides what one flow needs. New flows from other machines are never imported on their own (a
 * flow assigned to the server must not start running on the laptop); only flows this machine
 * already has follow the repo. A repo deletion never deletes here, and only a deletion made here
 * deletes from the repo.
 */
export function planZotzFlowSync(input: ZotzFlowSyncInput): ZotzFlowSyncAction {
  const { local, repo, synced, detached } = input
  if (local && repo) {
    if (local.hash === repo.hash) {
      return { kind: 'in_sync', hash: local.hash }
    }
    const localChanged = local.hash !== synced
    const repoChanged = repo.hash !== synced
    if (localChanged && !repoChanged) {
      return { kind: 'push', hash: local.hash }
    }
    if (repoChanged && !localChanged) {
      return { kind: 'pull', hash: repo.hash }
    }
    const winner = local.updatedAt >= repo.updatedAt ? 'local' : 'repo'
    return { kind: 'conflict', winner, hash: winner === 'local' ? local.hash : repo.hash }
  }
  if (local) {
    if (detached !== null && local.hash === detached) {
      return { kind: 'none' }
    }
    // Synced before and gone from the repo now: another machine deleted it.
    if (synced !== null && detached === null) {
      return { kind: 'detach', hash: local.hash }
    }
    return { kind: 'push', hash: local.hash }
  }
  if (repo) {
    // Only a deletion seen here removes the backup; a lost or wiped data folder never does.
    return input.deletedHere ? { kind: 'delete_remote' } : { kind: 'available' }
  }
  return synced !== null || detached !== null ? { kind: 'forget' } : { kind: 'none' }
}
