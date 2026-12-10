// Polls the repo for other machines' changes; idle or failing passes back off up to the max.
const PERIOD_MS = 5 * 60_000
const MAX_PERIOD_MS = 60 * 60_000

/** One pending poll at most; none while stopped or while backup is turned off. */
export class ZotzFlowBackupPoll {
  private timer: ReturnType<typeof setTimeout> | null = null
  private delayMs = PERIOD_MS
  private started = false

  constructor(
    private readonly isEnabled: () => boolean,
    private readonly run: () => void
  ) {}

  start(firstDelayMs: number): void {
    this.started = true
    this.arm(firstDelayMs)
  }

  stop(): void {
    this.started = false
    this.arm(null)
  }

  /** After any sync: poll again soon when it changed something, later each time it did not. */
  settle(changed: boolean): void {
    this.delayMs = changed ? PERIOD_MS : Math.min(this.delayMs * 2, MAX_PERIOD_MS)
    this.arm(this.delayMs)
  }

  private arm(delayMs: number | null): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (delayMs === null || !this.started || !this.isEnabled()) {
      return
    }
    this.timer = setTimeout(() => {
      this.timer = null
      this.run()
    }, delayMs)
    this.timer.unref?.()
  }
}
