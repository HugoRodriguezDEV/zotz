import { describe, expect, it } from 'vitest'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { makeWorktree } from '../../sidebar/worktree-list/listing/worktree-list-lineage-card-test-fixtures'
import { buildZotzProjectSections, type ZotzConversationRow } from './zotz-project-conversations'
import { splitZotzSectionsByMachine } from './zotz-machine-sections'

function repo(id: string, executionHostId?: Repo['executionHostId']): Repo {
  return {
    id,
    path: `/code/${id}`,
    displayName: 'api',
    badgeColor: '',
    addedAt: 1,
    upstream: { owner: 'acme', repo: 'api' },
    ...(executionHostId ? { executionHostId } : {})
  }
}

function worktree(repoId: string, id: string) {
  return {
    ...makeWorktree({ id, displayName: id, branch: id, sortOrder: 0, instanceId: id }),
    repoId
  }
}

function folder(id: string, hostId: ZotzConversationRow['hostId']): ZotzConversationRow {
  return {
    id,
    title: id,
    branch: null,
    shortName: null,
    lastActivityAt: 0,
    worktree: null,
    repo: null,
    hostId
  }
}

describe('splitZotzSectionsByMachine', () => {
  it('moves each other machine and its conversations out of the local project', () => {
    const sections = buildZotzProjectSections({
      repos: [repo('here'), repo('msi', 'runtime:msi'), repo('wsl', 'runtime:wsl-ubuntu')],
      worktreesByRepoId: {
        here: [worktree('here', 'sprint')],
        msi: [worktree('msi', 'pacientes'), worktree('msi', 'csv')],
        wsl: [worktree('wsl', 'linux')]
      },
      workspacesWithAgents: new Set()
    })
    const result = splitZotzSectionsByMachine({
      sections,
      folders: [folder('folder:home', 'local'), folder('folder:msi-home', 'runtime:msi')],
      isOtherMachine: (hostId) => hostId === 'runtime:msi'
    })

    expect(result.projects).toHaveLength(1)
    expect(result.projects[0].repo.id).toBe('here')
    expect(result.projects[0].multiHost).toBe(true)
    expect(result.projects[0].conversations.map((row) => row.id).sort()).toEqual([
      'linux',
      'sprint'
    ])
    expect(result.folders.map((row) => row.id)).toEqual(['folder:home'])
    expect(result.machines).toHaveLength(1)
    expect(result.machines[0].hostId).toBe('runtime:msi')
    expect(result.machines[0].projects[0].repo.id).toBe('msi')
    expect(result.machines[0].projects[0].multiHost).toBe(false)
    expect(result.machines[0].projects[0].conversations.map((row) => row.id).sort()).toEqual([
      'csv',
      'pacientes'
    ])
    expect(result.machines[0].folders.map((row) => row.id)).toEqual(['folder:msi-home'])
  })

  it('keeps a project that lives only on another machine out of Projects', () => {
    const sections = buildZotzProjectSections({
      repos: [repo('msi', 'runtime:msi')],
      worktreesByRepoId: { msi: [] },
      workspacesWithAgents: new Set()
    })
    const result = splitZotzSectionsByMachine({
      sections,
      folders: [],
      isOtherMachine: (hostId) => hostId === 'runtime:msi'
    })

    expect(result.projects).toEqual([])
    expect(result.machines.map((machine) => machine.projects[0].repo.id)).toEqual(['msi'])
  })
})
