import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../../shared/execution-host'
import type {
  ZotzLinkExternalMember,
  ZotzLinkGroup,
  ZotzLinkLeader
} from '../../../../../shared/zotz/conversation-links/zotz-conversation-links-contract'
import {
  ZOTZ_GROUP_TOMBSTONE_TTL_MS,
  type ZotzGroupsSaveParams,
  type ZotzHostGroup,
  type ZotzHostGroupMember,
  type ZotzHostGroupTombstone,
  type ZotzHostGroupsState
} from '../../../../../shared/zotz/groups/zotz-group-sync-contract'
import type { ZotzLinkMember, ZotzLinkMemberInfo } from './zotz-link-groups'

export type ZotzGroupTombstone = ZotzHostGroupTombstone

/** Everything but `updatedAt`, to tell whether a group really changed. */
function contentOf(group: ZotzLinkGroup): string {
  const { updatedAt: _updatedAt, ...rest } = group
  return JSON.stringify(rest)
}

/**
 * Stamps `updatedAt` on groups that are new or changed and remembers deleted ones, so the newest
 * version wins on servers shared with other clients.
 */
export function stampZotzGroupChanges(
  prev: readonly ZotzLinkGroup[],
  next: readonly ZotzLinkGroup[],
  deleted: readonly ZotzGroupTombstone[],
  now: number
): { groups: ZotzLinkGroup[]; deleted: ZotzGroupTombstone[] } {
  const before = new Map(prev.map((group) => [group.id, group]))
  const groups = next.map((group) => {
    const old = before.get(group.id)
    return old && contentOf(old) === contentOf(group) ? group : { ...group, updatedAt: now }
  })
  const kept = new Set(next.map((group) => group.id))
  const removed = prev
    .filter((group) => !kept.has(group.id))
    .map((group) => ({ id: group.id, deletedAt: now }))
  return {
    groups,
    deleted: [...deleted.filter((t) => !kept.has(t.id)), ...removed].filter(
      (tombstone) => now - tombstone.deletedAt < ZOTZ_GROUP_TOMBSTONE_TTL_MS
    )
  }
}

export type ZotzGroupSyncIdentity = {
  /** The server, as this client names it (`runtime:<id>`). */
  hostId: ExecutionHostId
  deviceId: string
  /** This client's machine name, shown to other clients next to its conversations. */
  machine: string
  describe: (member: ZotzLinkMember) => ZotzLinkMemberInfo
}

function toHostMember(
  member: ZotzLinkMember,
  identity: ZotzGroupSyncIdentity
): ZotzHostGroupMember | null {
  if (member.hostId === identity.hostId) {
    return { kind: 'self', path: member.path }
  }
  if (member.hostId === LOCAL_EXECUTION_HOST_ID) {
    return {
      kind: 'external',
      deviceId: identity.deviceId,
      path: member.path,
      machine: identity.machine,
      ...identity.describe(member)
    }
  }
  return null
}

function toHostGroup(group: ZotzLinkGroup, identity: ZotzGroupSyncIdentity): ZotzHostGroup {
  const members = [
    ...group.members.flatMap((member) => toHostMember(member, identity) ?? []),
    ...(group.external ?? []).map((external): ZotzHostGroupMember => ({
      kind: 'external',
      ...external
    }))
  ]
  const leader = group.leader
    ? 'hostId' in group.leader
      ? toHostMember(group.leader, identity)
      : (members.find((m) => m.kind === 'external' && leaderIs(group.leader, m.deviceId, m.path)) ??
        null)
    : null
  return {
    id: group.id,
    ...(group.name !== undefined ? { name: group.name } : {}),
    ...(group.order !== undefined ? { order: group.order } : {}),
    ...(leader ? { leader } : {}),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt ?? group.createdAt,
    members
  }
}

function leaderIs(leader: ZotzLinkLeader | undefined, deviceId: string, path: string): boolean {
  return !!leader && 'deviceId' in leader && leader.deviceId === deviceId && leader.path === path
}

function fromHostLeader(
  leader: ZotzHostGroupMember | undefined,
  identity: Pick<ZotzGroupSyncIdentity, 'hostId' | 'deviceId'>
): ZotzLinkLeader | null {
  if (!leader) {
    return null
  }
  if (leader.kind === 'self') {
    return { hostId: identity.hostId, path: leader.path }
  }
  return leader.deviceId === identity.deviceId
    ? { hostId: LOCAL_EXECUTION_HOST_ID, path: leader.path }
    : { deviceId: leader.deviceId, path: leader.path }
}

/**
 * What this client tells a server: its groups that hold that server's conversations, and deletes
 * of groups the server still keeps (a group whose last server conversation left counts as deleted
 * there). Groups the server already has at the same version are left out.
 */
export function projectZotzGroupsForHost(
  groups: readonly ZotzLinkGroup[],
  deleted: readonly ZotzGroupTombstone[],
  host: ZotzHostGroupsState,
  identity: ZotzGroupSyncIdentity
): ZotzGroupsSaveParams {
  const onHost = new Map(host.groups.map((group) => [group.id, group]))
  const hostDeleted = new Map(host.deleted.map((tombstone) => [tombstone.id, tombstone]))
  const result: ZotzGroupsSaveParams = { groups: [], deleted: [] }
  for (const group of groups) {
    const updatedAt = group.updatedAt ?? group.createdAt
    const known = onHost.get(group.id)
    const isNewer = !known || known.updatedAt < updatedAt
    if (group.members.some((member) => member.hostId === identity.hostId)) {
      const tombstone = hostDeleted.get(group.id)
      if (isNewer && !(tombstone && tombstone.deletedAt >= updatedAt)) {
        result.groups.push(toHostGroup(group, identity))
      }
    } else if (known && isNewer) {
      result.deleted.push({ id: group.id, deletedAt: updatedAt })
    }
  }
  for (const tombstone of deleted) {
    const known = onHost.get(tombstone.id)
    if (known && known.updatedAt <= tombstone.deletedAt) {
      result.deleted.push(tombstone)
    }
  }
  return result
}

function adoptHostGroup(
  hostGroup: ZotzHostGroup,
  local: ZotzLinkGroup | undefined,
  identity: Pick<ZotzGroupSyncIdentity, 'hostId' | 'deviceId'>
): ZotzLinkGroup {
  // This client alone adds and removes its own conversations (and those of other machines the
  // host doesn't keep), so its copy of them wins.
  const kept = local?.members.filter((m) => m.hostId !== identity.hostId)
  const members: ZotzLinkMember[] = []
  const external: ZotzLinkExternalMember[] = []
  for (const member of hostGroup.members) {
    if (member.kind === 'self') {
      members.push({ hostId: identity.hostId, path: member.path })
    } else if (member.deviceId === identity.deviceId) {
      if (
        !kept ||
        kept.some((m) => m.hostId === LOCAL_EXECUTION_HOST_ID && m.path === member.path)
      ) {
        members.push({ hostId: LOCAL_EXECUTION_HOST_ID, path: member.path })
      }
    } else {
      const { kind: _kind, ...rest } = member
      external.push(rest)
    }
  }
  for (const own of kept ?? []) {
    if (!members.some((m) => m.hostId === own.hostId && m.path === own.path)) {
      members.push(own)
    }
  }
  const leader = fromHostLeader(hostGroup.leader, identity)
  return {
    id: hostGroup.id,
    members,
    ...(leader ? { leader } : {}),
    createdAt: hostGroup.createdAt,
    updatedAt: hostGroup.updatedAt,
    ...(hostGroup.name !== undefined ? { name: hostGroup.name } : {}),
    ...(hostGroup.order !== undefined ? { order: hostGroup.order } : {}),
    ...(external.length > 0 ? { external } : {})
  }
}

/**
 * Takes what a server keeps into this client's groups: newer versions replace older ones, new
 * groups appear, and a server-side delete takes out that server's conversations (the group stays
 * while it still holds conversations of this machine).
 */
export function mergeZotzHostGroups(
  groups: readonly ZotzLinkGroup[],
  deleted: readonly ZotzGroupTombstone[],
  host: ZotzHostGroupsState,
  identity: Pick<ZotzGroupSyncIdentity, 'hostId' | 'deviceId'>
): ZotzLinkGroup[] {
  const localDeleted = new Map(deleted.map((tombstone) => [tombstone.id, tombstone]))
  const result = [...groups]
  for (const hostGroup of host.groups) {
    const tombstone = localDeleted.get(hostGroup.id)
    if (tombstone && tombstone.deletedAt >= hostGroup.updatedAt) {
      continue
    }
    const index = result.findIndex((group) => group.id === hostGroup.id)
    const local = index === -1 ? undefined : result[index]
    if (local && (local.updatedAt ?? local.createdAt) >= hostGroup.updatedAt) {
      continue
    }
    const adopted = adoptHostGroup(hostGroup, local, identity)
    if (index === -1) {
      result.push(adopted)
    } else {
      result[index] = adopted
    }
  }
  for (const tombstone of host.deleted) {
    const index = result.findIndex((group) => group.id === tombstone.id)
    const local = index === -1 ? undefined : result[index]
    if (!local || (local.updatedAt ?? local.createdAt) > tombstone.deletedAt) {
      continue
    }
    if (!local.members.some((m) => m.hostId === identity.hostId) && !local.external) {
      continue
    }
    const members = local.members.filter((m) => m.hostId !== identity.hostId)
    const { external: _external, ...rest } = local
    if (members.length === 0) {
      result.splice(index, 1)
    } else {
      result[index] = { ...rest, members }
    }
  }
  return result
}
