import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import type { ZotzTaskBoardArchivedTask, ZotzTaskBoardSource } from './tasks/zotz-task-board-types'
import type { ZotzTaskConnectorConfig } from './tasks/zotz-task-connector-types'
import type { ZotzTaskBoardView } from './tasks/zotz-task-board-views'
import type { ZotzTaskRelayConfig } from './tasks/zotz-task-relay-types'
import type { ZotzMobileRelayConfig } from './mobile-relay/zotz-mobile-relay-types'
import type { ZotzLinkGroup } from './conversation-links/zotz-conversation-links-contract'
import type { ZotzFlowsGitBackupConfig } from './flows/zotz-flow-git-backup'

/** Settings only Zotz reads; kept out of GlobalSettings' body so upstream syncs merge cleanly. */
export type ZotzGlobalSettings = {
  /** 'unset' shows the first-run wizard; 'server' keeps the node awake and network-exposed. */
  zotzMachineMode?: 'unset' | 'personal' | 'server'
  /** Catalog agents already offered once, so only ones added later start hidden. */
  zotzSeenTuiAgents?: TuiAgent[]
  /** Check, download and offer releases of the fork; off only when set to false. */
  zotzUpdatesEnabled?: boolean
  /** Hold agent launches until they fit in memory; off only when set to false. */
  zotzAgentQueueEnabled?: boolean
  /** Download Orca's plugin catalogs and safety list; off unless set to true, since Zotz is a fork. */
  zotzOrcaPluginCatalogEnabled?: boolean
  /** App version whose startup already checked (and if needed registered) the `zotz` command. */
  zotzCliRegisteredVersion?: string
  /** 'orca' brings back upstream's workspace cards; anything else is the simple project list. */
  zotzSidebarLayout?: 'conductor' | 'orca'
  /** Each other machine's conversations sit in their own list under the project; on unless false. */
  zotzGroupRemoteByMachine?: boolean
  /** GitHub Projects shown on the task board, in the order they were picked. */
  zotzTaskBoardSources?: ZotzTaskBoardSource[]
  /** Finished tasks hidden from the task board's Done column. */
  zotzTaskBoardArchived?: ZotzTaskBoardArchivedTask[]
  /** External task services (zotz-tasks/v1 feeds or imported files) shown on the task board. */
  zotzTaskConnectors?: ZotzTaskConnectorConfig[]
  /** Saved task board views (filter, layout, grouping, sorting). */
  zotzTaskBoardViews?: ZotzTaskBoardView[]
  /** Optional own webhook relay for instant board updates; absent or disabled means none. */
  zotzTaskRelay?: ZotzTaskRelayConfig
  /** Own relay for the phone app (Settings → Mobile); absent or disabled means none. */
  zotzMobileRelay?: ZotzMobileRelayConfig
  /**
   * Conversations linked to work together. Groups with a server's conversations are also kept on
   * that server (`zotz.groups.*`), so every client paired with it shows them.
   */
  zotzConversationLinks?: ZotzLinkGroup[]
  /** Groups deleted here, until every server that held them has heard (pruned after 30 days). */
  zotzDeletedGroups?: { id: string; deletedAt: number }[]
  /** This client's id in server-held groups, so it recognizes its own conversations there. */
  zotzDeviceId?: string
  /** Agent-created conversations already placed in their group (`host\npath`), so a drag out sticks. */
  zotzPlacedConversations?: string[]
  /** Where each agent stands in a pixel room (group map, machine…): room key → agent key → fractions. */
  zotzAgentRoomPositions?: Record<string, Record<string, [number, number]>>
  /** The saved profile already moved to the Zotz Night look once. */
  zotzNightLookApplied?: boolean
  /** The saved dictation model was already checked once against the languages the user speaks. */
  zotzDictationLanguagesChecked?: boolean
  /** GitHub repo that backs up and shares this machine's flows (SPEC-flows §7.1). */
  zotzFlowsGitBackup?: ZotzFlowsGitBackupConfig
}
