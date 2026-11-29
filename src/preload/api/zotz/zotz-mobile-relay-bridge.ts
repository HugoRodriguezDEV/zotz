import { ipcRenderer } from 'electron'
import type { ZotzMobileRelayState } from '../../../shared/zotz/mobile-relay/zotz-mobile-relay-types'
import type { PreloadApi } from '../../api-types'

export const zotzMobileRelayApi = {
  state: () => ipcRenderer.invoke('zotzMobileRelay:state'),
  onChanged: (callback: (state: ZotzMobileRelayState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: ZotzMobileRelayState): void =>
      callback(state)
    ipcRenderer.on('zotzMobileRelay:changed', listener)
    return () => ipcRenderer.removeListener('zotzMobileRelay:changed', listener)
  },
  jwks: () => ipcRenderer.invoke('zotzMobileRelay:jwks'),
  check: (url: string) => ipcRenderer.invoke('zotzMobileRelay:check', url)
} satisfies PreloadApi['zotzMobileRelay']
