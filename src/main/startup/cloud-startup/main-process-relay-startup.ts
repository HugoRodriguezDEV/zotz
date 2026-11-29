import { app, powerMonitor } from 'electron'
import { getOrcaCloudAuthConfig } from '../../orca-profiles/cloud-auth/profile-cloud-auth-config'
import { isZotzCloudFeatureAllowed } from '../../../shared/zotz/zotz-network-policy'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import type { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { DesktopRelayService } from '../../runtime/mobile-cloud-relay/desktop-relay-service'
import { createDesktopRelayServiceInstaller } from '../../runtime/mobile-cloud-relay/desktop-relay-service-installer'
import {
  currentZotzOwnRelayServiceOptions,
  startZotzOwnRelay
} from '../../zotz/mobile-relay/zotz-own-relay-controller'
import { publishDesktopRelayStatus } from './main-process-relay-status'
import { mainProcessState as state } from '../main-process-state'

// Register before proxy readiness; the installer waits before its first request.
export function startDesktopRelayService(runtimeRpc: OrcaRuntimeRpcServer): void {
  installDesktopRelayService(runtimeRpc)
  // Zotz: Settings → Mobile → Own relay swaps the service in place (src/main/zotz/mobile-relay).
  if (state.store) {
    startZotzOwnRelay({
      store: state.store,
      userDataPath: getProfileUserDataPath(),
      onServiceChanged: () => {
        state.desktopRelayInstaller?.suspend()
        state.desktopRelayService?.stop()
        state.desktopRelayService = null
        runtimeRpc.setMobileRelayPairingProvider(null)
        publishDesktopRelayStatus('offline')
        installDesktopRelayService(runtimeRpc)
      }
    })
  }
  // Sleep can expire the token with no retry timer; resume is the recovery opportunity.
  powerMonitor.on('resume', () => state.desktopRelayService?.ensureLive())
}

function installDesktopRelayService(runtimeRpc: OrcaRuntimeRpcServer): void {
  const installer = createDesktopRelayServiceInstaller({
    runtimeRpc,
    whenNetworkReady: state.initialProxyApplicationReady,
    isFenced: () => state.isQuitting,
    create: () => {
      const ownRelay = currentZotzOwnRelayServiceOptions()
      const cloudAuth = getOrcaCloudAuthConfig()
      const auth =
        ownRelay ??
        (cloudAuth.configured && isZotzCloudFeatureAllowed('relay')
          ? { authConfig: cloudAuth.config }
          : null)
      return auth
        ? new DesktopRelayService({
            ...auth,
            userDataPath: getProfileUserDataPath(),
            appVersion: app.getVersion(),
            runtimeRpc,
            onStatus: publishDesktopRelayStatus
          })
        : null
    },
    onInstalled: (service) => {
      state.desktopRelayService = service
    }
  })
  state.desktopRelayInstaller = installer
  runtimeRpc.setMobileRelayPairingProviderInstaller(() => installer.ensure())
  void installer.ensure()
}
