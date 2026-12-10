/** Hosts that keep the groups their conversations belong to (`zotz.groups.list` / `zotz.groups.save`). */
export const ZOTZ_GROUPS_RUNTIME_CAPABILITY = 'zotz.groups.v1' as const

/** Deleted groups are remembered this long, so every client hears about the delete. */
export const ZOTZ_GROUP_TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** A conversation on a client machine (not this host), as that client described it. */
export type ZotzHostGroupExternalMember = {
  kind: 'external'
  /** `zotzDeviceId` of the client that owns it; only that client adds, removes or opens it. */
  deviceId: string
  path: string
  machine: string
  shortName: string
  title: string
}

/** A group member as the host keeps it: one of its own worktrees, or a client's conversation. */
export type ZotzHostGroupMember = { kind: 'self'; path: string } | ZotzHostGroupExternalMember

/** A group as the host that owns its conversations keeps it; paths are the host's own. */
export type ZotzHostGroup = {
  id: string
  name?: string
  order?: number
  /** Conversation that leads the group (one of `members`), when it has one. */
  leader?: ZotzHostGroupMember
  createdAt: number
  /** Last change on any client; the newest version of a group wins. */
  updatedAt: number
  members: ZotzHostGroupMember[]
}

export type ZotzHostGroupTombstone = { id: string; deletedAt: number }

export type ZotzHostGroupsState = {
  /** Moves on every change, so clients skip unchanged lists. */
  revision: number
  groups: ZotzHostGroup[]
  deleted: ZotzHostGroupTombstone[]
}

export type ZotzGroupsListResult = ZotzHostGroupsState & {
  /** The answering machine's own name, so a client can label its conversations for others. */
  hostName: string
}

export type ZotzGroupsSaveParams = {
  groups: ZotzHostGroup[]
  deleted: ZotzHostGroupTombstone[]
}

/**
 * Applies a client's changes to the host's groups: per group the newest `updatedAt` wins, and a
 * delete wins over versions that are not newer than it. Old tombstones are dropped.
 */
export function applyZotzHostGroupChanges(
  state: ZotzHostGroupsState,
  changes: ZotzGroupsSaveParams,
  now: number
): ZotzHostGroupsState {
  const groups = new Map(state.groups.map((group) => [group.id, group]))
  const deleted = new Map(state.deleted.map((tombstone) => [tombstone.id, tombstone]))
  let changed = false
  for (const tombstone of changes.deleted) {
    const current = groups.get(tombstone.id)
    const known = deleted.get(tombstone.id)
    if (current && current.updatedAt > tombstone.deletedAt) {
      continue
    }
    if (current) {
      groups.delete(tombstone.id)
      changed = true
    }
    if (!known || known.deletedAt < tombstone.deletedAt) {
      deleted.set(tombstone.id, tombstone)
      changed = true
    }
  }
  for (const group of changes.groups) {
    const current = groups.get(group.id)
    const tombstone = deleted.get(group.id)
    if (tombstone && tombstone.deletedAt >= group.updatedAt) {
      continue
    }
    if (current && current.updatedAt >= group.updatedAt) {
      continue
    }
    groups.set(group.id, group)
    deleted.delete(group.id)
    changed = true
  }
  const kept = [...deleted.values()].filter(
    (tombstone) => now - tombstone.deletedAt < ZOTZ_GROUP_TOMBSTONE_TTL_MS
  )
  if (kept.length !== deleted.size) {
    changed = true
  }
  return changed
    ? { revision: state.revision + 1, groups: [...groups.values()], deleted: kept }
    : state
}
