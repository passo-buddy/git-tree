export type Commit = {
  hash: string
  parents: string[]
  refs: string
  subject: string
  when: string
  author: string
}

export type Tree = {
  repo: string
  branch: string
  commits: Commit[]
  error?: string
  /** Local branch names (refs/heads/*), to tell remote-only branches apart. */
  locals?: string[]
  /** Remote names (`git remote`). */
  remotes?: string[]
  /** Current branch vs its upstream: commits only here / only there. */
  ahead?: number
  behind?: number
  upstream?: string
  /** Last `git fetch`: ISO time, or why it failed. */
  fetchedAt?: string
  fetchError?: string
}

declare module 'claude-code' {
  interface PluginState {
    'git-tree': {
      tree: Shaped<Tree | null>
      onlyCurrent: Shaped<boolean>
      autoFetch: Shaped<boolean>
      limit: Shaped<number>
    }
  }
}
