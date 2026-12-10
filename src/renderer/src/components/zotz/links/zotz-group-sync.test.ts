import { describe, expect, it } from 'vitest'
import { applyZotzHostGroupChanges } from '../../../../../shared/zotz/groups/zotz-group-sync-contract'
import {
  mergeZotzHostGroups,
  projectZotzGroupsForHost,
  stampZotzGroupChanges
} from './zotz-group-sync'

const empty = { revision: 0, groups: [], deleted: [] }
const describeMember = (member: { path: string }) => ({
  shortName: member.path.slice(1),
  title: `Title ${member.path}`
})
// The same server, as each laptop names it.
const fromMac = {
  hostId: 'runtime:katana-on-mac' as const,
  deviceId: 'mac',
  machine: 'MacBook',
  describe: describeMember
}
const fromLinux = {
  hostId: 'runtime:katana-on-linux' as const,
  deviceId: 'linux',
  machine: 'Linux box',
  describe: describeMember
}

describe('zotz group sync', () => {
  it('shows a group made on one laptop on another laptop paired with the same server', () => {
    const macGroups = [
      {
        id: 'g1',
        name: 'Agenda',
        order: 0,
        createdAt: 1,
        updatedAt: 5,
        members: [
          { hostId: 'local' as const, path: '/mac-panel' },
          { hostId: 'runtime:katana-on-mac' as const, path: '/srv/back' }
        ]
      }
    ]
    const pushed = projectZotzGroupsForHost(macGroups, [], empty, fromMac)
    const server = applyZotzHostGroupChanges(empty, pushed, 10)

    expect(mergeZotzHostGroups([], [], server, fromLinux)).toEqual([
      {
        id: 'g1',
        name: 'Agenda',
        order: 0,
        createdAt: 1,
        updatedAt: 5,
        members: [{ hostId: 'runtime:katana-on-linux', path: '/srv/back' }],
        external: [
          {
            deviceId: 'mac',
            path: '/mac-panel',
            machine: 'MacBook',
            shortName: 'mac-panel',
            title: 'Title /mac-panel'
          }
        ]
      }
    ])
  })

  it('takes a newer rename from the server but keeps its own conversations', () => {
    const server = applyZotzHostGroupChanges(
      empty,
      {
        groups: [
          {
            id: 'g1',
            name: 'Renamed',
            createdAt: 1,
            updatedAt: 9,
            members: [{ kind: 'self', path: '/srv/back' }]
          }
        ],
        deleted: []
      },
      10
    )
    const local = [
      {
        id: 'g1',
        name: 'Agenda',
        createdAt: 1,
        updatedAt: 5,
        members: [
          { hostId: 'local' as const, path: '/mac-panel' },
          { hostId: 'runtime:katana-on-mac' as const, path: '/srv/back' }
        ]
      }
    ]

    expect(mergeZotzHostGroups(local, [], server, fromMac)).toEqual([
      {
        id: 'g1',
        name: 'Renamed',
        createdAt: 1,
        updatedAt: 9,
        members: [
          { hostId: 'runtime:katana-on-mac', path: '/srv/back' },
          { hostId: 'local', path: '/mac-panel' }
        ]
      }
    ])
  })

  it('keeps the newer version on the server and lets a delete win over older versions', () => {
    const group = (updatedAt: number, name: string) => ({
      id: 'g1',
      name,
      createdAt: 1,
      updatedAt,
      members: [{ kind: 'self' as const, path: '/srv/back' }]
    })
    let server = applyZotzHostGroupChanges(empty, { groups: [group(8, 'new')], deleted: [] }, 10)
    server = applyZotzHostGroupChanges(server, { groups: [group(6, 'old')], deleted: [] }, 10)
    expect(server.groups.map((g) => g.name)).toEqual(['new'])

    server = applyZotzHostGroupChanges(
      server,
      { groups: [], deleted: [{ id: 'g1', deletedAt: 9 }] },
      10
    )
    server = applyZotzHostGroupChanges(server, { groups: [group(7, 'stale')], deleted: [] }, 10)
    expect(server.groups).toEqual([])
    expect(server.deleted).toEqual([{ id: 'g1', deletedAt: 9 }])
  })

  it('removes a group deleted elsewhere unless it still holds conversations of this machine', () => {
    const server = {
      revision: 3,
      groups: [],
      deleted: [
        { id: 'g1', deletedAt: 9 },
        { id: 'g2', deletedAt: 9 }
      ]
    }
    const local = [
      {
        id: 'g1',
        createdAt: 1,
        updatedAt: 5,
        name: 'Only server',
        members: [{ hostId: 'runtime:katana-on-mac' as const, path: '/srv/a' }]
      },
      {
        id: 'g2',
        createdAt: 1,
        updatedAt: 5,
        name: 'Mixed',
        members: [
          { hostId: 'local' as const, path: '/mac-panel' },
          { hostId: 'runtime:katana-on-mac' as const, path: '/srv/b' }
        ]
      }
    ]

    expect(mergeZotzHostGroups(local, [], server, fromMac)).toEqual([
      {
        id: 'g2',
        createdAt: 1,
        updatedAt: 5,
        name: 'Mixed',
        members: [{ hostId: 'local', path: '/mac-panel' }]
      }
    ])
  })

  it('stamps only changed groups and remembers deleted ones', () => {
    const a = { id: 'a', createdAt: 1, updatedAt: 2, members: [] }
    const b = { id: 'b', createdAt: 1, updatedAt: 2, members: [] }
    const result = stampZotzGroupChanges([a, b], [{ ...a, name: 'A' }], [], 50)
    expect(result).toEqual({
      groups: [{ id: 'a', name: 'A', createdAt: 1, updatedAt: 50, members: [] }],
      deleted: [{ id: 'b', deletedAt: 50 }]
    })
  })
})
