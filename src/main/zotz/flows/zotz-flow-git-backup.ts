import { join } from 'node:path'
import { z } from 'zod'
import { readJsonFile, SerialJsonWriter } from '../zotz-json-file'
import {
  zotzFlowsBackupRemoteUrl,
  type ZotzFlowsBackupReport,
  type ZotzFlowsBackupStatus,
  type ZotzFlowsGitBackupConfig
} from '../../../shared/zotz/flows/zotz-flow-git-backup'
import type { ZotzFlowStore } from './zotz-flow-store'
import { zotzGitErrorMessage, ZotzFlowsGitRepo } from './zotz-flow-git-repo'
import {
  readZotzRepoFlows,
  runZotzFlowSyncPass,
  type ZotzFlowSyncState,
  type ZotzRepoFlow
} from './zotz-flow-git-sync-pass'
import { ZotzFlowBackupPoll } from './zotz-flow-backup-poll'

function zotzFlowsBackupChanged(report: ZotzFlowsBackupReport): boolean {
  return (
    report.pulled.length + report.pushed.length + report.conflicts.length + report.detached.length >
    0
  )
}

const STATE_FILE = 'zotz-flows-sync.json'
const SAVE_DEBOUNCE_MS = 30_000
const FIRST_SYNC_DELAY_MS = 10_000
// A manual run waits for a fresh copy only when the last sync is older than this.
const FRESH_ENOUGH_MS = 60_000

const StateSchema = z
  .object({
    repo: z.string().nullable().catch(null),
    synced: z.record(z.string(), z.string()).catch({}),
    detached: z.record(z.string(), z.string()).catch({}),
    deleted: z.array(z.string()).catch([])
  })
  .catch({ repo: null, synced: {}, detached: {}, deleted: [] })

export type ZotzFlowsGitBackupDeps = {
  store: ZotzFlowStore
  userDataPath: string
  readConfig: () => ZotzFlowsGitBackupConfig | null
  notify: (title: string, body: string) => void
  now?: () => number
}

function listNames(names: readonly string[]): string {
  return names.length > 3
    ? `${names.slice(0, 3).join(', ')} +${names.length - 3}`
    : names.join(', ')
}

/**
 * Keeps this machine's flows and a GitHub repo in step (SPEC-flows §7.1). The local
 * `zotz-flows.json` stays the copy runs use; the repo is the shared source other machines follow.
 */
export class ZotzFlowsGitBackup {
  private readonly repo: ZotzFlowsGitRepo
  private readonly writer = new SerialJsonWriter()
  private readonly now: () => number
  private state: ZotzFlowSyncState | null = null
  private repoFlows = new Map<string, ZotzRepoFlow>()
  private running: Promise<ZotzFlowsBackupReport> | null = null
  private again = false
  // Store events caused by applying the repo must not schedule another sync.
  private applying = false
  private debounce: ReturnType<typeof setTimeout> | null = null
  private readonly poll = new ZotzFlowBackupPoll(
    () => this.deps.readConfig()?.enabled === true,
    () => void this.syncQuietly()
  )
  private current: ZotzFlowsBackupStatus = {
    state: 'off',
    repo: null,
    lastSyncAt: null,
    error: null,
    available: []
  }

  constructor(private readonly deps: ZotzFlowsGitBackupDeps) {
    this.repo = new ZotzFlowsGitRepo(deps.userDataPath)
    this.now = deps.now ?? Date.now
  }

  start(): () => void {
    const unsubscribe = this.deps.store.subscribe((event) => {
      if (event.type === 'run' || this.applying) {
        return
      }
      if (event.type === 'flow_deleted') {
        void this.markDeleted(event.flowId)
      }
      this.scheduleSoon()
    })
    this.poll.start(FIRST_SYNC_DELAY_MS)
    return () => {
      unsubscribe()
      this.poll.stop()
      if (this.debounce) {
        clearTimeout(this.debounce)
      }
    }
  }

  status(): ZotzFlowsBackupStatus {
    const config = this.deps.readConfig()
    return config?.enabled
      ? { ...this.current, repo: config.repo }
      : { ...this.current, state: 'off', repo: config?.repo ?? null }
  }

  /** Syncs now; a call during a sync waits for it and runs once more after. */
  sync(): Promise<ZotzFlowsBackupReport> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.runSync()
      .then(
        (report) => {
          this.poll.settle(zotzFlowsBackupChanged(report))
          return report
        },
        (error: unknown) => {
          this.poll.settle(false)
          throw error
        }
      )
      .finally(() => {
        this.running = null
        if (this.again) {
          this.again = false
          void this.syncQuietly()
        }
      })
    return this.running
  }

  /** Before a manual run: get the newest copy if the last sync is old, without waiting long. */
  async ensureFresh(maxWaitMs: number): Promise<void> {
    if (
      !this.deps.readConfig()?.enabled ||
      this.now() - (this.current.lastSyncAt ?? 0) < FRESH_ENOUGH_MS
    ) {
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      this.sync().catch(() => undefined),
      new Promise((resolve) => {
        timer = setTimeout(resolve, maxWaitMs)
      })
    ])
    clearTimeout(timer)
  }

  /** Brings flows from the repo that this machine lacks, turned off. Null restores every one. */
  async restore(ids: readonly string[] | null): Promise<string[]> {
    await this.sync()
    const state = await this.loadState()
    const restored: string[] = []
    const slugs = new Set(this.deps.store.listFlows().map((flow) => flow.slug))
    this.applying = true
    try {
      for (const [id, entry] of this.repoFlows) {
        const wanted = !ids || ids.includes(id) || ids.includes(entry.draft.slug)
        if (!wanted || this.deps.store.getFlow(id)) {
          continue
        }
        if (slugs.has(entry.draft.slug)) {
          throw new Error(
            `"${entry.draft.slug}" is already the slug of another flow here; rename it first.`
          )
        }
        const now = this.now()
        this.deps.store.putFlowFromBackup({
          ...entry.draft,
          hostId: 'local',
          enabled: false,
          createdAt: now,
          updatedAt: entry.updatedAt || now
        })
        slugs.add(entry.draft.slug)
        state.synced[id] = entry.hash
        restored.push(entry.draft.name)
      }
    } finally {
      this.applying = false
      await this.saveState(state)
      this.current = { ...this.current, available: this.availableNow() }
    }
    return restored
  }

  private scheduleSoon(): void {
    if (!this.deps.readConfig()?.enabled) {
      return
    }
    if (this.debounce) {
      clearTimeout(this.debounce)
    }
    this.debounce = setTimeout(() => {
      this.debounce = null
      void this.syncQuietly()
    }, SAVE_DEBOUNCE_MS)
    this.debounce.unref?.()
  }

  private async syncQuietly(): Promise<void> {
    try {
      await this.sync()
    } catch (error) {
      console.warn('[zotz-flows] GitHub backup failed:', zotzGitErrorMessage(error))
    }
  }

  private async markDeleted(id: string): Promise<void> {
    const state = await this.loadState()
    if (!state.deleted.includes(id)) {
      state.deleted.push(id)
      await this.saveState(state)
    }
  }

  private async loadState(): Promise<ZotzFlowSyncState> {
    this.state ??= StateSchema.parse(
      (await readJsonFile(join(this.deps.userDataPath, STATE_FILE))) ?? {}
    )
    return this.state
  }

  private async saveState(state: ZotzFlowSyncState): Promise<void> {
    this.state = state
    await this.writer.write(join(this.deps.userDataPath, STATE_FILE), { version: 1, ...state })
  }

  private availableNow(): ZotzFlowsBackupStatus['available'] {
    return [...this.repoFlows.entries()]
      .filter(([id]) => !this.deps.store.getFlow(id))
      .map(([id, entry]) => ({ id, name: entry.draft.name, slug: entry.draft.slug }))
  }

  private async runSync(): Promise<ZotzFlowsBackupReport> {
    const config = this.deps.readConfig()
    const url = config?.enabled ? zotzFlowsBackupRemoteUrl(config.repo) : null
    const report: ZotzFlowsBackupReport = { pulled: [], pushed: [], conflicts: [], detached: [] }
    if (!config || !url) {
      this.current = { ...this.current, state: 'off' }
      return report
    }
    this.current = { ...this.current, state: 'syncing' }
    try {
      await this.syncWith(config, url, report)
    } catch (error) {
      this.current = { ...this.current, state: 'failing', error: zotzGitErrorMessage(error) }
      throw error
    }
    this.current = {
      ...this.current,
      state: 'ok',
      error: null,
      lastSyncAt: this.now(),
      available: this.availableNow()
    }
    this.tell(report)
    return report
  }

  private async syncWith(
    config: ZotzFlowsGitBackupConfig,
    url: string,
    report: ZotzFlowsBackupReport
  ): Promise<void> {
    let state = await this.loadState()
    if (state.repo !== config.repo) {
      // Another repo: nothing synced with it yet.
      state = { repo: config.repo, synced: {}, detached: {}, deleted: state.deleted }
    }
    const branch = await this.repo.prepare(url)
    this.repoFlows = await readZotzRepoFlows(this.repo, this.deps.store)
    this.applying = true
    let pass: Awaited<ReturnType<typeof runZotzFlowSyncPass>>
    try {
      pass = await runZotzFlowSyncPass({
        store: this.deps.store,
        repo: this.repo,
        repoFlows: this.repoFlows,
        state,
        report,
        now: this.now()
      })
    } finally {
      this.applying = false
    }
    // What came from the repo is already true on both sides, even if the push below fails.
    await this.saveState(state)
    const count = report.pushed.length + report.conflicts.length
    await this.repo.commitAndPush(branch, `Zotz: sincroniza ${count} flow${count === 1 ? '' : 's'}`)
    Object.assign(state.synced, pass.pendingSynced)
    for (const id of pass.pendingForget) {
      delete state.synced[id]
      this.repoFlows.delete(id)
    }
    // A deletion is done once its file is gone from the repo.
    state.deleted = state.deleted.filter((id) => this.repoFlows.has(id))
    await this.saveState(state)
  }

  private tell(report: ZotzFlowsBackupReport): void {
    if (report.pulled.length > 0) {
      this.deps.notify(
        'Flows updated from GitHub',
        `A newer version came from the backup repo: ${listNames(report.pulled)}.`
      )
    }
    if (report.conflicts.length > 0) {
      this.deps.notify(
        'Flows changed in two places',
        `Kept the newest version of ${listNames(report.conflicts)}; the other is in the repo under conflicts/.`
      )
    }
    if (report.detached.length > 0) {
      this.deps.notify(
        'Flows deleted on GitHub',
        `${listNames(report.detached)} stay here without backup; save them again to back them up.`
      )
    }
  }
}
