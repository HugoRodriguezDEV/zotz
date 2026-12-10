import { join } from 'node:path'
import { isJsonRecord } from '../zotz-json-record'
import { SerialJsonWriter, readJsonFile } from '../zotz-json-file'
import { getCanonicalUserDataPath } from '../../persistence/loading-store/user-data-path'
import {
  ZotzHostGroupSchema,
  ZotzHostGroupTombstoneFileSchema
} from '../../../shared/rpc-contract/zotz/zotz-group-params'
import {
  applyZotzHostGroupChanges,
  type ZotzGroupsSaveParams,
  type ZotzHostGroupsState
} from '../../../shared/zotz/groups/zotz-group-sync-contract'

const GROUPS_FILE = 'zotz-groups.json'

function readState(stored: unknown): ZotzHostGroupsState {
  if (!isJsonRecord(stored)) {
    return { revision: 0, groups: [], deleted: [] }
  }
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
  return {
    revision: typeof stored.revision === 'number' ? stored.revision : 0,
    groups: list(stored.groups).flatMap((group) => {
      const parsed = ZotzHostGroupSchema.safeParse(group)
      return parsed.success ? [parsed.data] : []
    }),
    deleted: list(stored.deleted).flatMap((tombstone) => {
      const parsed = ZotzHostGroupTombstoneFileSchema.safeParse(tombstone)
      return parsed.success ? [parsed.data] : []
    })
  }
}

/** Groups that hold this host's conversations, so every client paired with it shows them. */
export class ZotzGroupStore {
  private readonly writer = new SerialJsonWriter()
  private state: Promise<ZotzHostGroupsState> | null = null
  // Each save must start from the one before it.
  private saves: Promise<unknown> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  list(): Promise<ZotzHostGroupsState> {
    this.state ??= readJsonFile(this.filePath).then(readState)
    return this.state
  }

  save(changes: ZotzGroupsSaveParams, now = Date.now()): Promise<ZotzHostGroupsState> {
    const run = this.saves.then(async () => {
      const current = await this.list()
      const next = applyZotzHostGroupChanges(current, changes, now)
      if (next !== current) {
        this.state = Promise.resolve(next)
        await this.writer.write(this.filePath, { version: 1, ...next })
      }
      return next
    })
    this.saves = run.catch(() => undefined)
    return run
  }
}

let store: ZotzGroupStore | null = null

export function getZotzGroupStore(): ZotzGroupStore {
  store ??= new ZotzGroupStore(join(getCanonicalUserDataPath(), GROUPS_FILE))
  return store
}
