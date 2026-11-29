import React from 'react'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import type { ExecutionHostId } from '../../../../../shared/execution-host'
import type { ZotzConversationRow, ZotzProjectSection } from './zotz-project-conversations'
import type { ZotzMachineSection } from './zotz-machine-sections'
import { ZotzHostDot } from '../host-color/ZotzHostDot'
import { ZotzPixelIcon } from '../pixel-icon/ZotzPixelIcon'

function MachineHeader({
  hostId,
  color
}: {
  hostId: ExecutionHostId
  color: string
}): React.JSX.Element {
  const label = useAppStore((state) => selectExecutionHostDisplayLabel(state, hostId))
  return (
    <div className="flex min-w-0 items-center gap-2 px-2 py-1.5">
      <span className="flex h-6 w-5 shrink-0 items-center justify-center text-worktree-sidebar-foreground">
        <ZotzPixelIcon name="server" />
      </span>
      <span className="min-w-0 truncate font-zotz-display text-[17px] font-extrabold text-worktree-sidebar-foreground leading-6 tracking-normal subpixel-antialiased">
        {label}
      </span>
      <ZotzHostDot color={color} />
    </div>
  )
}

/** "Servers": each other machine, named and colored, with its own projects and folders under it. */
export function ZotzMachineSections({
  sections,
  colorOf,
  header,
  renderProject,
  renderFolder
}: {
  /** Only machines holding a visible project or open folder, so never a whole SSH host catalog. */
  sections: readonly ZotzMachineSection[]
  colorOf: (hostId: ExecutionHostId) => string | null
  header: (label: string, action: React.ReactNode) => React.JSX.Element
  renderProject: (section: ZotzProjectSection) => React.ReactNode
  renderFolder: (row: ZotzConversationRow) => React.ReactNode
}): React.JSX.Element | null {
  const t = useTranslate()
  if (sections.length === 0) {
    return null
  }
  return (
    <>
      {header(t('zotz.sidebar.servers', 'Servers'), null)}
      {sections.map(({ hostId, projects, folders }) => (
        <section key={hostId} data-zotz-machine={hostId} className="mb-3">
          <MachineHeader hostId={hostId} color={colorOf(hostId) ?? 'transparent'} />
          {projects.map(renderProject)}
          {folders.length > 0 ? (
            <div className="px-2 pt-1 font-zotz-display text-sm font-extrabold tracking-[0.02em] text-worktree-sidebar-foreground/75 subpixel-antialiased">
              {t('zotz.sidebar.folders', 'Folders')}
            </div>
          ) : null}
          {folders.map(renderFolder)}
        </section>
      ))}
    </>
  )
}
