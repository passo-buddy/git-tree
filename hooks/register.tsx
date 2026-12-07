import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Commit, Tree } from '../types'

const PANE = 'git-tree'
const TITLE = 'Branch tree'
const LIMIT = 300
const MORE = 200
const limit = atom({ plugin: 'git-tree', key: 'limit' } as const, LIMIT, { shape: 'limit-1' })
const tree = atom({ plugin: 'git-tree', key: 'tree' } as const, null, { shape: 'tree-1' })
const autoOn = atom({ plugin: 'git-tree', key: 'autoFetch' } as const, true, { shape: 'auto-1' })
const onlyCurrent = atom({ plugin: 'git-tree', key: 'onlyCurrent' } as const, false, {
  shape: 'only-1',
})

const LANES = ['#0969da', '#2da44e', '#bf3989', '#d4a72c', '#8250df', '#cf222e', '#1b7c83', '#e16f24']

// ---------- layout: one lane per line of history, Sourcetree-style ----------

type Seg = { r1: number; c1: number; r2: number; c2: number; color: string }
type Node = { row: number; col: number; color: string }

export function layout(commits: Commit[]): { nodes: Node[]; segs: Seg[]; width: number } {
  const lanes: (string | null)[] = []
  const colors: string[] = []
  const fresh: boolean[] = []
  const nodes: Node[] = []
  const segs: Seg[] = []
  let next = 0
  let width = 1
  const color = (i: number) => colors[i] ?? '#888'
  const free = (avoid = -1) => {
    for (let i = 0; i < lanes.length; i++) if (lanes[i] === null && i !== avoid) return i
    return lanes.length === avoid ? lanes.length + 1 : lanes.length
  }
  const open = (i: number, hash: string) => {
    while (lanes.length <= i) {
      lanes.push(null)
      colors.push('#888')
      fresh.push(false)
    }
    lanes[i] = hash
    colors[i] = LANES[next++ % LANES.length] ?? '#888'
    fresh[i] = true
  }

  commits.forEach((c, r) => {
    const mine: number[] = []
    lanes.forEach((h, i) => {
      if (h === c.hash) mine.push(i)
    })
    let col = mine[0]
    if (col === undefined) {
      col = free()
      open(col, c.hash)
    }
    if (r > 0) {
      lanes.forEach((h, i) => {
        if (h === null || fresh[i]) return
        segs.push({ r1: r - 1, c1: i, r2: r, c2: h === c.hash ? col : i, color: color(i) })
      })
    }
    for (const i of mine.slice(1)) lanes[i] = null
    fresh.fill(false)
    nodes.push({ row: r, col, color: color(col) })

    const [first, ...rest] = c.parents
    lanes[col] = first ?? null
    for (const p of rest) {
      let j = lanes.indexOf(p)
      if (j < 0 || j === col) {
        j = free(col)
        open(j, p)
      }
      segs.push({ r1: r, c1: col, r2: r + 1, c2: j, color: color(j) })
    }
    width = Math.max(width, lanes.length, col + 1)
    while (lanes.length && lanes[lanes.length - 1] === null) {
      lanes.pop()
      colors.pop()
      fresh.pop()
    }
  })

  // Lines whose parent lies below the window run off the bottom.
  const last = commits.length - 1
  lanes.forEach((h, i) => {
    if (h !== null && !fresh[i]) segs.push({ r1: last, c1: i, r2: last + 1, c2: i, color: color(i) })
  })

  return { nodes, segs, width }
}

// ---------- drawing ----------

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// Rough text width: wide (CJK) characters count nearly double.
const textWidth = (s: string, px = 6.6) =>
  [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? px * 1.75 : px), 0)

type Chip = { text: string; fill: string }

// Remote-tracking refs: gray when a local branch of that name exists,
// purple with ☁ when the branch lives only on the remote.
export function chips(
  refs: string,
  branch: string,
  locals: string[] = [],
  remotes: string[] = ['origin', 'upstream'],
): Chip[] {
  if (!refs.trim()) return []
  const local = new Set(locals)
  return refs.split(', ').flatMap((raw): Chip[] => {
    if (raw === 'HEAD' || raw.endsWith('/HEAD')) return []
    if (raw.startsWith('HEAD -> ')) return [{ text: `● ${raw.slice(8)}`, fill: '#1a7f37' }]
    if (raw.startsWith('tag: ')) return [{ text: raw.slice(5), fill: '#9a6700' }]
    if (raw === 'refs/stash') return [{ text: 'stash', fill: '#6e7781' }]
    const remote = remotes.find(r => raw.startsWith(`${r}/`))
    if (remote) {
      const name = raw.slice(remote.length + 1)
      return local.has(name) ? [{ text: raw, fill: '#57606a' }] : [{ text: `☁ ${raw}`, fill: '#8250df' }]
    }
    return [{ text: raw, fill: raw === branch ? '#1a7f37' : '#0969da' }]
  })
}

// Clock time of a fetch (absolute, so the label never goes stale between redraws).
const clockTime = (iso?: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

// `paneWidth` in CSS pixels: the drawing is laid out at that width so it is
// shown at its true size, not shrunk to fit the pane.
export function svg(t: Tree, paneWidth = 760): Piece[] {
  const LANE = 14
  const X0 = 12
  const { nodes, segs, width } = layout(t.commits)
  const tx = X0 + width * LANE + 6
  const W = Math.max(Math.round(paneWidth), tx + 220)
  // Narrow pane: hash and age go on a second line under the subject.
  const isTwoLine = W - tx < 520
  const ROW = isTwoLine ? 40 : 26
  const H = t.commits.length * ROW + 8
  const x = (c: number) => X0 + c * LANE
  const y = (r: number) => r * ROW + ROW / 2

  const lines = segs.map(s => {
    const [x1, y1, x2, y2] = [x(s.c1), y(s.r1), x(s.c2), y(s.r2)]
    const d =
      x1 === x2
        ? `M${x1} ${y1}V${y2}`
        : `M${x1} ${y1}C${x1} ${y1 + ROW * 0.6} ${x2} ${y2 - ROW * 0.6} ${x2} ${y2}`
    return `<path d="${d}" stroke="${s.color}" stroke-width="2" fill="none"/>`
  })

  const rows = t.commits.map((c, r) => {
    const n = nodes[r] ?? { row: r, col: 0, color: '#888' }
    const isHead = c.refs.startsWith('HEAD')
    const dot = isHead
      ? `<circle cx="${x(n.col)}" cy="${y(r)}" r="5.5" class="bg" stroke="${n.color}" stroke-width="2.5"/>`
      : `<circle cx="${x(n.col)}" cy="${y(r)}" r="4.5" fill="${n.color}"/>`
    const top = isTwoLine ? y(r) - 7 : y(r)
    let cx = tx
    const tags = chips(c.refs, t.branch, t.locals, t.remotes).map(ch => {
      const label = cut(ch.text, 26)
      const w = textWidth(label, 7.4) + 10
      const out = `<rect x="${cx}" y="${top - 9}" width="${w}" height="18" rx="4" fill="${ch.fill}"/><text x="${cx + 5}" y="${top + 4.5}" class="chip">${esc(label)}</text>`
      cx += w + 4
      return out
    })
    const meta = `${c.hash.slice(0, 7)} · ${c.when.replace(' ago', '')}`
    const room = W - 12 - cx - (isTwoLine ? 0 : textWidth(meta, 6.8) + 12)
    let subject = c.subject
    while (subject.length > 4 && textWidth(subject, isHead ? 7.2 : 6.7) > room) subject = subject.slice(0, -2)
    if (subject !== c.subject) subject = `${subject.slice(0, -1)}…`
    const metaText = isTwoLine
      ? `<text x="${tx}" y="${y(r) + 13}" class="m">${esc(meta)}</text>`
      : `<text x="${W - 8}" y="${y(r) + 4.5}" class="m" text-anchor="end">${esc(meta)}</text>`
    return {
      bg: `<rect x="0" y="${r * ROW}" width="${W}" height="${ROW}" class="row ${r % 2 ? 'odd' : 'even'}"><title>${esc(`${c.hash}\n${c.author} · ${c.when}\n\n${c.subject}`)}</title></rect>`,
      fg: [
        dot,
        ...tags,
        `<text x="${cx}" y="${top + 4.5}" class="${isHead ? 'head' : ''}">${esc(subject)}</text>`,
        metaText,
      ].join(''),
    }
  })

  const style = `
text,circle,path{pointer-events:none}
text{font:13px -apple-system,BlinkMacSystemFont,"Hiragino Sans",system-ui,sans-serif;fill:#1f2328}
.m{fill:#6e7781;font-size:12px}.chip{fill:#fff;font-size:12px;font-weight:600}.head{font-weight:700}
.paper,.bg{fill:#fff}.even{fill:transparent}.odd{fill:rgba(127,127,127,.07)}.row:hover{fill:rgba(9,105,218,.14)}
@media (prefers-color-scheme:dark){text{fill:#e6edf3}.m{fill:#8b949e}.chip{fill:#fff}.paper,.bg{fill:#1b1b1b}}`

  // The pane fits a tall drawing into a short frame, shrinking it; so the tree
  // is cut into pieces of CHUNK rows, each its own drawing at its true size.
  // Each piece is a window (viewBox) on the same coordinates, holding the
  // rows inside it and every line that crosses it.
  const pieces: Piece[] = []
  for (let a = 0; a < t.commits.length; a += CHUNK) {
    const b = Math.min(a + CHUNK, t.commits.length) - 1
    const top = a * ROW
    const h = (b - a + 1) * ROW + (b === t.commits.length - 1 ? 8 : 0)
    const inside = rows.slice(a, b + 1)
    const crossing = lines.filter((_, i) => {
      const s = segs[i]
      return s !== undefined && s.r1 <= b && s.r2 >= a
    })
    // Stripes under the lines; dots and labels over them.
    pieces.push({
      width: W,
      height: h,
      source: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 ${top} ${W} ${h}"><style>${style}</style><rect x="0" y="${top}" width="${W}" height="${h}" class="paper"/>${inside
        .map(row => row.bg)
        .join('')}${crossing.join('')}${inside.map(row => row.fg).join('')}</svg>`,
    })
  }
  void H

  return pieces
}

const CHUNK = 15
type Piece = { width: number; height: number; source: string }

// ---------- reading the repository ----------

export function parseLog(out: string): Commit[] {
  return out
    .split('\x1e')
    .map(s => s.replace(/^\n/, ''))
    .filter(Boolean)
    .map(rec => {
      const [hash, parents, refs, subject, when, author] = rec.split('\x1f')
      return {
        hash: hash ?? '',
        parents: parents ? parents.split(' ') : [],
        refs: refs ?? '',
        subject: subject ?? '',
        when: when ?? '',
        author: author ?? '',
      }
    })
}

type Api = EngineInterface

let last = ''

async function home($: Api): Promise<string> {
  return (await $.env.get('HOME')) ?? ''
}

async function load($: Api, repo: string): Promise<Tree> {
  const root = await $.process.run(['git', '-C', repo, 'rev-parse', '--show-toplevel'])
  if (root.exitCode !== 0) return { repo, branch: '', commits: [], error: 'git のリポジトリではありません' }
  const top = root.stdout.trim()
  const head = await $.process.run(['git', '-C', top, 'rev-parse', '--abbrev-ref', 'HEAD'])
  const only = await read($, onlyCurrent)
  const [heads, remoteList, up] = await Promise.all([
    $.process.run(['git', '-C', top, 'for-each-ref', '--format=%(refname:short)', 'refs/heads']),
    $.process.run(['git', '-C', top, 'remote']),
    $.process.run(['git', '-C', top, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']),
  ])
  const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean)
  const upstream = up.exitCode === 0 ? up.stdout.trim() : undefined
  let ahead: number | undefined
  let behind: number | undefined
  if (upstream) {
    const ab = await $.process.run(['git', '-C', top, 'rev-list', '--left-right', '--count', 'HEAD...@{u}'])
    const [a, b] = ab.stdout.trim().split(/\s+/).map(Number)
    if (ab.exitCode === 0) [ahead, behind] = [a, b]
  }
  const log = await $.process.run([
    'git',
    '-C',
    top,
    'log',
    '--topo-order',
    `-n${await read($, limit)}`,
    '--format=%H%x1f%P%x1f%D%x1f%s%x1f%ar%x1f%an%x1e',
    // "Only this branch" still shows its upstream, so remote commits appear.
    ...(only ? ['HEAD', ...(upstream ? ['@{u}'] : [])] : ['--all']),
  ])
  if (log.exitCode !== 0) return { repo: top, branch: '', commits: [], error: log.stderr.trim() }
  return {
    repo: top,
    branch: head.stdout.trim(),
    commits: parseLog(log.stdout),
    locals: lines(heads.stdout),
    remotes: lines(remoteList.stdout),
    upstream,
    ahead,
    behind,
    ...(fetchInfo[top] ?? {}),
  }
}

// ---------- fetching remotes ----------

const FETCH_EVERY = 3 * 60 * 1000
const fetchInfo: Record<string, { fetchedAt?: string; fetchError?: string }> = {}
let fetching = false

// Updates remote-tracking refs only (no merge, no checkout). Never prompts:
// a remote that needs a password just fails and says so.
async function fetchRemotes($: Api, notify = false): Promise<void> {
  if (fetching) return
  const repo = await pickRepo($)
  if (!repo) return
  fetching = true
  try {
    const r = await $.process.run(['git', '-C', repo, 'fetch', '--all', '--prune', '--quiet'], {
      env: { GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10' },
      timeoutMs: 90_000,
    })
    fetchInfo[repo] =
      r.exitCode === 0
        ? { fetchedAt: new Date().toISOString() }
        : { fetchedAt: fetchInfo[repo]?.fetchedAt, fetchError: r.stderr.trim().split('\n').pop() || `exit ${r.exitCode}` }
  } catch (err) {
    fetchInfo[repo] = { fetchedAt: fetchInfo[repo]?.fetchedAt, fetchError: String(err) }
  } finally {
    fetching = false
  }
  const info = fetchInfo[repo]
  if (notify) await $.ui.toast(info?.fetchError ? `fetch 失敗: ${info.fetchError}` : 'リモートを取得しました')
  await refresh($, true)
}

async function autoFetch($: Api): Promise<boolean> {
  return read($, autoOn)
}

async function pickRepo($: Api): Promise<string | null> {
  const saved = (await $.store.get('repo')) as string | undefined
  if (saved) return saved
  const cwd = await $.session.cwd()
  const r = await $.process.run(['git', '-C', cwd, 'rev-parse', '--show-toplevel'])
  return r.exitCode === 0 ? r.stdout.trim() : null
}

async function refresh($: Api, force = false): Promise<void> {
  const repo = await pickRepo($)
  const t = repo ? await load($, repo) : null
  const key = JSON.stringify(t)
  if (key === last && !force) return
  last = key
  await update($, tree, () => t)
}

async function setRepo($: Api, path: string): Promise<string | null> {
  const homeDir = await home($)
  const p = path.trim()
  const t = await load($, p.startsWith('~') ? homeDir + p.slice(1) : p)
  if (t.error) return t.error
  await $.store.set('repo', t.repo)
  const recent = ((await $.store.get('recent')) as string[] | undefined) ?? []
  await $.store.set('recent', [t.repo, ...recent.filter(r => r !== t.repo)].slice(0, 6))
  await refresh($, true)
  if (await autoFetch($)) void fetchRemotes($)
  return null
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'git-tree',
      description: "Show a repository's branch tree in a pane (/git-tree <path> switches repository)",
    })
    const savedAuto = (await $.store.get('autoFetch')) as boolean | undefined
    await update($, autoOn, () => savedAuto ?? true)
    await refresh($, true)
    $.clock.every(5000, () => void refresh($))
    $.clock.every(FETCH_EVERY, async () => {
      if (await autoFetch($)) await fetchRemotes($)
    })
    if (await autoFetch($)) void fetchRemotes($)
    void $.ui.open({ id: PANE, title: TITLE })

    return next(e)
  })

  on('command.run', { command: 'git-tree' }, async ($, e) => {
    if (e.args.trim()) {
      const err = await setRepo($, e.args)
      if (err) return { text: `${e.args.trim()}: ${err}` }
    }
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'ブランチツリーのパネルを開きました。' }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (e.tool === 'Bash') void refresh($)

    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Text, Button, Input } = els
    const t = await read($, tree)
    const only = await read($, onlyCurrent)
    const recent = ((await $.store.get('recent')) as string[] | undefined) ?? []
    const homeDir = await home($)
    const auto = await autoFetch($)
    const sync = t?.upstream
      ? `${t.upstream} より ↑${t.ahead ?? 0} ↓${t.behind ?? 0}`
      : t?.branch
        ? '上流なし'
        : ''
    const fetched = t?.fetchError
      ? `fetch 失敗: ${t.fetchError}`
      : t?.fetchedAt
        ? `${clockTime(t.fetchedAt)} に取得`
        : fetching
          ? '取得中…'
          : '未取得'

    const header = (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Text weight="semibold">{t ? t.repo.replace(homeDir, '~') : 'リポ未選択'}</Text>
          {t?.branch ? <Text dimColor>({t.branch})</Text> : null}
        </Box>
        {t && !t.error ? (
          <Box flexDirection="row" gap={1}>
            <Text dimColor>{sync}</Text>
            <Text dimColor>·</Text>
            <Text color={t.fetchError ? 'error' : undefined} dimColor={!t.fetchError}>
              {fetched}
            </Text>
            <Text dimColor>· ☁ = リモートにだけある枝</Text>
          </Box>
        ) : null}
        <Box flexDirection="row" gap={1}>
          <Button key="refresh" onPress={() => refresh($, true)}>
            更新
          </Button>
          <Button key="fetch" onPress={() => fetchRemotes($, true)}>
            リモートを取得
          </Button>
          <Button
            key="auto-fetch"
            onPress={async () => {
              await $.store.set('autoFetch', !auto)
              await update($, autoOn, () => !auto)
            }}
          >
            {auto ? '自動取得: 入（3分毎）' : '自動取得: 切'}
          </Button>
          <Button
            key="scope"
            onPress={async () => {
              await update($, onlyCurrent, v => !v)
              await refresh($, true)
            }}
          >
            {only ? '全ブランチを表示' : '今のブランチだけ'}
          </Button>
          {recent
            .filter(r => r !== t?.repo)
            .map(r => (
              <Button key={`recent:${r}`} onPress={() => setRepo($, r)}>
                {r.split('/').pop() ?? r}
              </Button>
            ))}
        </Box>
        <Input
          key="repo-path"
          placeholder="リポのパス（例: ~/projects/my-app）を入れて Enter"
          onSubmit={async (v: string) => {
            const err = await setRepo($, v)
            if (err) await $.ui.toast(`${v}: ${err}`)
          }}
        />
      </Box>
    )

    if (!t)
      return (
        <Box flexDirection="column" gap={1}>
          {header}
          <Text dimColor>上の欄にリポのパスを入れてください。</Text>
        </Box>
      )
    if (t.error)
      return (
        <Box flexDirection="column" gap={1}>
          {header}
          <Text color="error">{t.error}</Text>
        </Box>
      )

    const max = await read($, limit)
    const oldest = t.commits[t.commits.length - 1]
    const footer = (
      <Box flexDirection="row" gap={1}>
        <Text dimColor>
          {t.commits.length} 件{oldest ? `・いちばん古いもの ${oldest.when}` : ''}
          {t.commits.length < max ? '（全件）' : ''}
        </Text>
        {t.commits.length >= max ? (
          <Button
            key="more"
            onPress={async () => {
              await update($, limit, v => v + MORE)
              await refresh($, true)
            }}
          >
            {`さらに ${MORE} 件`}
          </Button>
        ) : null}
        {max > LIMIT ? (
          <Button
            key="less"
            onPress={async () => {
              await update($, limit, () => LIMIT)
              await refresh($, true)
            }}
          >
            {`${LIMIT} 件に戻す`}
          </Button>
        ) : null}
      </Box>
    )

    if ('Svg' in els) {
      const { Svg } = els
      // The pane reports its width in code-font cells (about 7.8 px each).
      const pixels = Math.max(300, Math.round((e.viewport?.columns ?? 60) * 7.8) - 16)
      return (
        <Box flexDirection="column" gap={1}>
          {header}
          <Box flexDirection="column">
            {svg(t, pixels).map((p, i) => (
              <Svg
                source={p.source}
                width={p.width}
                height={p.height}
                alt={`${t.repo} のブランチツリー（${i * CHUNK + 1}〜${Math.min((i + 1) * CHUNK, t.commits.length)} 件目）`}
                isInteractive
              />
            ))}
          </Box>
          {footer}
        </Box>
      )
    }

    // Terminal: no drawing element there, so a plain list.
    const room = Math.max(1, (e.viewport?.rows ?? 24) - 8)
    return (
      <Box flexDirection="column">
        {header}
        {t.commits.slice(0, room).map(c => (
          <Text>
            <Text color="warning">{c.hash.slice(0, 7)}</Text>{' '}
            {c.refs ? <Text color="success">({c.refs}) </Text> : null}
            {c.subject}
          </Text>
        ))}
      </Box>
    )
  })
}
