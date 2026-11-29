import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/constants'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { AppState } from '@/store/types'
import ZotzProjectSidebar from './ZotzProjectSidebar'
import {
  msiRuntime,
  repo,
  rodri,
  stubEmptyZotzAgentQueue,
  worktree
} from './zotz-project-sidebar-fixture-models'

const zotz = repo('zotz', 'zotz')

const uni: Repo = { ...repo('uni', 'uni'), executionHostId: 'runtime:msi' }

export const remoteProjects = defineFixture({
  width: 300,
  setup: stubEmptyZotzAgentQueue,
  store: {
    repos: [zotz, rodri, uni],
    runtimeEnvironments: [msiRuntime],
    worktreesByRepo: {
      zotz: [worktree('zotz', 'main', 'main', { isMainWorktree: true })],
      rodri: [worktree('rodri', 'main', 'rodri', { isMainWorktree: true })],
      uni: [worktree('uni', 'main', 'uni', { isMainWorktree: true })]
    }
  },
  render: () => (
    <div className="flex h-[400px] flex-col bg-worktree-sidebar">
      <ZotzProjectSidebar />
    </div>
  )
})

const apiUpstream = { owner: 'acme', repo: 'api-pagos' }
const apiLocal: Repo = { ...repo('api-local', 'api-pagos'), upstream: apiUpstream }
const apiMsi: Repo = {
  ...repo('api-msi', 'api-pagos'),
  upstream: apiUpstream,
  executionHostId: 'runtime:msi'
}

export const projectAcrossMachines = defineFixture({
  width: 300,
  setup: stubEmptyZotzAgentQueue,
  store: {
    repos: [apiLocal, apiMsi],
    runtimeEnvironments: [{ ...msiRuntime, name: 'MSI Server' }],
    worktreesByRepo: {
      'api-local': [
        worktree('api-local', 'repartir-sprint', 'Repartir el sprint', { lastActivityAt: 4 })
      ],
      'api-msi': [
        worktree('api-msi', 'paginar-pacientes', 'Paginar el endpoint de pacientes', {
          lastActivityAt: 3
        }),
        worktree('api-msi', 'exportar-csv', 'Exportar reportes a CSV', { lastActivityAt: 2 })
      ]
    }
  },
  render: () => (
    <div className="flex h-[400px] flex-col bg-worktree-sidebar">
      <ZotzProjectSidebar />
    </div>
  )
})

// Three machines hold the project; the MSI also has a project and a loose folder of its own.
const apiMini: Repo = {
  ...repo('api-mini', 'api-pagos'),
  upstream: apiUpstream,
  executionHostId: 'runtime:mac-mini'
}
const msiFolder: FolderWorkspace = {
  id: 'msi-home',
  projectGroupId: 'msi-home',
  name: '~',
  folderPath: '/home/isai',
  executionHostId: 'runtime:msi',
  linkedTask: null,
  comment: '',
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1,
  createdAt: 1,
  updatedAt: 1
}
const msiFolderKey = folderWorkspaceKey(msiFolder.id)
const acrossThreeMachines = {
  repos: [apiLocal, zotz, apiMsi, apiMini, rodri],
  runtimeEnvironments: [
    { ...msiRuntime, name: 'MSI Server' },
    { ...msiRuntime, id: 'mac-mini', name: 'Mac mini' }
  ],
  folderWorkspaces: [msiFolder],
  tabsByWorktree: {
    [msiFolderKey]: [
      {
        id: 'msi-home-tab',
        ptyId: null,
        worktreeId: msiFolderKey,
        title: 'Terminal',
        customTitle: null,
        color: null,
        sortOrder: 0,
        createdAt: 1
      }
    ]
  },
  worktreesByRepo: {
    'api-local': [
      worktree('api-local', 'repartir-sprint', 'Repartir el sprint', { lastActivityAt: 4 })
    ],
    zotz: [worktree('zotz', 'mejorar-vistas', 'Mejorar vistas', { lastActivityAt: 6 })],
    'api-msi': [
      worktree('api-msi', 'paginar-pacientes', 'Paginar el endpoint de pacientes', {
        lastActivityAt: 5
      }),
      worktree('api-msi', 'paginar-tests', 'Tests de la paginación', {
        lastActivityAt: 4,
        cliProvenance: {
          kind: 'created-by-cli',
          startupAgent: 'claude',
          createdAt: 1,
          zotzParentWorktreeId: 'api-msi::paginar-pacientes'
        }
      }),
      worktree('api-msi', 'exportar-csv', 'Exportar reportes a CSV', { lastActivityAt: 2 })
    ],
    'api-mini': [worktree('api-mini', 'cache-redis', 'Cache con Redis', { lastActivityAt: 3 })],
    rodri: [worktree('rodri', 'backups', 'Respaldos nocturnos', { lastActivityAt: 1 })]
  }
} satisfies Partial<AppState>

export const projectByMachine = defineFixture({
  width: 300,
  setup: stubEmptyZotzAgentQueue,
  store: acrossThreeMachines,
  render: () => (
    <div className="flex h-[860px] flex-col bg-worktree-sidebar">
      <ZotzProjectSidebar />
    </div>
  )
})

export const projectByMachineOff = defineFixture({
  width: 300,
  setup: stubEmptyZotzAgentQueue,
  store: {
    ...acrossThreeMachines,
    settings: {
      ...getDefaultSettings('/home/fixture'),
      zotzGroupRemoteByMachine: false,
      // Already placed, so group placement doesn't rewrite settings through the web fallback.
      zotzPlacedConversations: ['runtime:msi\n/code/api-msi/paginar-tests']
    }
  },
  render: () => (
    <div className="flex h-[860px] flex-col bg-worktree-sidebar">
      <ZotzProjectSidebar />
    </div>
  )
})
