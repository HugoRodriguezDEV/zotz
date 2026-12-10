import { describe, expect, it } from 'vitest'
import {
  planZotzFlowSync,
  stableZotzJson,
  zotzFlowsBackupRemoteUrl,
  type ZotzFlowSyncInput
} from './zotz-flow-git-backup'

function plan(input: Partial<ZotzFlowSyncInput>) {
  return planZotzFlowSync({
    id: 'f1',
    local: null,
    repo: null,
    synced: null,
    detached: null,
    deletedHere: false,
    ...input
  })
}

const side = (hash: string, updatedAt = 1) => ({ hash, updatedAt, name: 'Flow' })

describe('planZotzFlowSync', () => {
  it('pushes a local edit and pulls a repo edit', () => {
    expect(plan({ local: side('b'), repo: side('a'), synced: 'a' })).toEqual({
      kind: 'push',
      hash: 'b'
    })
    expect(plan({ local: side('a'), repo: side('b'), synced: 'a' })).toEqual({
      kind: 'pull',
      hash: 'b'
    })
  })

  it('lets the newer side win when both changed', () => {
    expect(plan({ local: side('b', 5), repo: side('c', 9), synced: 'a' })).toEqual({
      kind: 'conflict',
      winner: 'repo',
      hash: 'c'
    })
    expect(plan({ local: side('b', 9), repo: side('c', 5), synced: 'a' })).toEqual({
      kind: 'conflict',
      winner: 'local',
      hash: 'b'
    })
  })

  it('never imports a flow that only the repo has', () => {
    expect(plan({ repo: side('a') })).toEqual({ kind: 'available' })
    // A wiped data folder keeps `synced` but lost the flow: the backup must survive.
    expect(plan({ repo: side('a'), synced: 'a' })).toEqual({ kind: 'available' })
  })

  it('deletes from the repo only what was deleted here', () => {
    expect(plan({ repo: side('a'), synced: 'a', deletedHere: true })).toEqual({
      kind: 'delete_remote'
    })
  })

  it('keeps a flow deleted elsewhere until it is edited again', () => {
    expect(plan({ local: side('a'), synced: 'a' })).toEqual({ kind: 'detach', hash: 'a' })
    expect(plan({ local: side('a'), detached: 'a' })).toEqual({ kind: 'none' })
    expect(plan({ local: side('b'), detached: 'a' })).toEqual({ kind: 'push', hash: 'b' })
  })
})

describe('stableZotzJson', () => {
  it('writes the same bytes whatever the key order', () => {
    expect(stableZotzJson({ b: 1, a: { d: [{ y: 1, x: 2 }], c: undefined } })).toBe(
      '{\n  "a": {\n    "d": [\n      {\n        "x": 2,\n        "y": 1\n      }\n    ]\n  },\n  "b": 1\n}\n'
    )
  })
})

describe('zotzFlowsBackupRemoteUrl', () => {
  it('accepts owner/name and git URLs only', () => {
    expect(zotzFlowsBackupRemoteUrl('HugoRodriguezDEV/zotz-flows')).toBe(
      'https://github.com/HugoRodriguezDEV/zotz-flows.git'
    )
    expect(zotzFlowsBackupRemoteUrl('git@github.com:a/b.git')).toBe('git@github.com:a/b.git')
    expect(zotzFlowsBackupRemoteUrl('not a repo')).toBeNull()
  })
})
