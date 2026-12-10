import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import {
  ZOTZ_FLOWS_BACKUP_DIR,
  ZOTZ_FLOWS_BACKUP_SUFFIX
} from '../../../shared/zotz/flows/zotz-flow-git-backup'

const CLONE_DIR = 'zotz-flows-repo'
const NETWORK_TIMEOUT_MS = 120_000
const LOCAL_TIMEOUT_MS = 30_000
// The backup repo is Zotz's own; commits don't need (or reveal) the user's git identity.
const COMMIT_IDENTITY = [
  '-c',
  'user.name=Zotz',
  '-c',
  'user.email=zotz-flows@users.noreply.github.com'
]

/** The short reason git gave, without the noise of a whole stderr dump. */
export function zotzGitErrorMessage(error: unknown): string {
  const stderr =
    error && typeof error === 'object' && 'stderr' in error && typeof error.stderr === 'string'
      ? error.stderr
      : ''
  const line = stderr
    .split('\n')
    .map((entry) => entry.trim())
    .find((entry) => /^(fatal|error|remote):/i.test(entry))
  return line ?? (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? ''
}

/** The local clone of the flows repo, in this machine's data folder. */
export class ZotzFlowsGitRepo {
  readonly dir: string

  constructor(userDataPath: string) {
    this.dir = join(userDataPath, CLONE_DIR)
  }

  private git(args: string[], timeout = LOCAL_TIMEOUT_MS, cwd = this.dir) {
    // Never wait on a credentials prompt: a backup with no auth fails and says so.
    return gitExecFileAsync(args, {
      cwd,
      timeout,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    })
  }

  /** Clones or refreshes the repo and lands on the remote branch; returns that branch. */
  async prepare(url: string): Promise<string> {
    const cloned = await access(join(this.dir, '.git')).then(
      () => true,
      () => false
    )
    if (!cloned) {
      await rm(this.dir, { recursive: true, force: true })
      await mkdir(dirname(this.dir), { recursive: true })
      await this.git(['clone', '--quiet', url, CLONE_DIR], NETWORK_TIMEOUT_MS, dirname(this.dir))
    } else {
      await this.git(['remote', 'set-url', 'origin', url])
      await this.git(['fetch', '--quiet', '--prune', 'origin'], NETWORK_TIMEOUT_MS)
    }
    const branch = await this.remoteBranch()
    if (branch.exists) {
      // The local store is the source for this machine's side: the clone only mirrors the remote.
      await this.git(['checkout', '--quiet', '--force', '-B', branch.name, `origin/${branch.name}`])
      await this.git(['clean', '-fdq'])
    } else {
      // Empty repo: the first push creates the branch.
      await this.git(['symbolic-ref', 'HEAD', `refs/heads/${branch.name}`])
    }
    return branch.name
  }

  private async remoteBranch(): Promise<{ name: string; exists: boolean }> {
    try {
      const { stdout } = await this.git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
      const name = stdout.trim().replace(/^origin\//, '')
      if (name) {
        return { name, exists: true }
      }
    } catch {
      // A fetched (not cloned) remote has no origin/HEAD; look for the usual names.
    }
    for (const name of ['main', 'master']) {
      try {
        await this.git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${name}`])
        return { name, exists: true }
      } catch {
        // Not this one.
      }
    }
    return { name: 'main', exists: false }
  }

  /** Every flow file, keyed by its path inside the repo. */
  async readFlowFiles(): Promise<Map<string, string>> {
    const files = new Map<string, string>()
    const dir = join(this.dir, ZOTZ_FLOWS_BACKUP_DIR)
    const names = await readdir(dir).catch((): string[] => [])
    for (const name of names.filter((entry) => entry.endsWith(ZOTZ_FLOWS_BACKUP_SUFFIX))) {
      files.set(`${ZOTZ_FLOWS_BACKUP_DIR}/${name}`, await readFile(join(dir, name), 'utf8'))
    }
    return files
  }

  async write(path: string, text: string): Promise<void> {
    const target = join(this.dir, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, text, 'utf8')
  }

  async remove(path: string): Promise<void> {
    await rm(join(this.dir, path), { force: true })
  }

  /** Commits what changed and pushes it; false when there was nothing to push. */
  async commitAndPush(branch: string, message: string): Promise<boolean> {
    await this.git(['add', '-A'])
    const { stdout } = await this.git(['status', '--porcelain'])
    if (!stdout.trim()) {
      return false
    }
    await this.git([...COMMIT_IDENTITY, 'commit', '--quiet', '-m', message])
    await this.git(['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], NETWORK_TIMEOUT_MS)
    return true
  }
}
