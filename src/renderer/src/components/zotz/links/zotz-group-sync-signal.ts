const listeners = new Set<() => void>()

/** Asks the group sync to push now (after a local change) instead of waiting for its next tick. */
export function requestZotzGroupSync(): void {
  for (const listener of listeners) {
    listener()
  }
}

export function onZotzGroupSyncRequest(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
