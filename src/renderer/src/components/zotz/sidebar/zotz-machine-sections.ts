import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host'
import type { ZotzConversationRow, ZotzProjectSection } from './zotz-project-conversations'

/** Another machine's part of the sidebar: its copy of each project, then its loose folders. */
export type ZotzMachineSection = {
  hostId: ExecutionHostId
  projects: ZotzProjectSection[]
  folders: ZotzConversationRow[]
}

/**
 * Takes every other machine out of Projects and Folders into a section of its own, so a remote
 * conversation never reads as part of this computer's project. Machines come in a stable order.
 */
export function splitZotzSectionsByMachine(input: {
  sections: readonly ZotzProjectSection[]
  folders: readonly ZotzConversationRow[]
  isOtherMachine: (hostId: ExecutionHostId) => boolean
}): {
  projects: ZotzProjectSection[]
  folders: ZotzConversationRow[]
  machines: ZotzMachineSection[]
} {
  const { isOtherMachine } = input
  const machines = new Map<ExecutionHostId, ZotzMachineSection>()
  const machineOf = (hostId: ExecutionHostId): ZotzMachineSection => {
    const machine = machines.get(hostId) ?? { hostId, projects: [], folders: [] }
    machines.set(hostId, machine)
    return machine
  }
  const projects: ZotzProjectSection[] = []
  for (const section of input.sections) {
    const hereRepos = section.repos.filter((repo) => !isOtherMachine(getRepoExecutionHostId(repo)))
    if (hereRepos.length > 0) {
      projects.push({
        ...section,
        repo:
          hereRepos.find((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID) ??
          hereRepos[0],
        repos: hereRepos,
        multiHost: new Set(hereRepos.map(getRepoExecutionHostId)).size > 1,
        conversations: section.conversations.filter((row) => !isOtherMachine(row.hostId))
      })
    }
    for (const repo of section.repos) {
      const hostId = getRepoExecutionHostId(repo)
      if (!isOtherMachine(hostId)) {
        continue
      }
      const machine = machineOf(hostId)
      const project = machine.projects.find((entry) => entry.key === section.key)
      if (project) {
        project.repos.push(repo)
        continue
      }
      machine.projects.push({
        key: section.key,
        repo,
        repos: [repo],
        multiHost: false,
        conversations: section.conversations.filter((row) => row.hostId === hostId)
      })
    }
  }
  const folders = input.folders.filter((row) => {
    if (!isOtherMachine(row.hostId)) {
      return true
    }
    machineOf(row.hostId).folders.push(row)
    return false
  })
  return {
    projects,
    folders,
    machines: [...machines.values()].sort((a, b) =>
      a.hostId < b.hostId ? -1 : a.hostId > b.hostId ? 1 : 0
    )
  }
}
