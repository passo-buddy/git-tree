// 確かめ方の 1 枚（.claude/skills/verify/SKILL.md）の「速い確かめ」。本物の git とリモートには触らない。
//   claude plugin test .
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { chips, layout, parseLog } from '../hooks/register'

const PANE = {
  plugin: 'git-tree',
  component: 'Pane',
  requestId: 'git-tree',
  props: {
    title: 'Branch tree',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

// git log の 1 件（register.tsx の --format と同じ区切り）
const rec = (hash: string, parents: string, refs: string, subject: string) =>
  [hash, parents, refs, subject, '2 days ago', 'me'].join('\x1f') + '\x1e\n'

// d（マージ）→ b と c → a
const LOG =
  rec('dddddddd', 'bbbbbbbb cccccccc', 'HEAD -> main, origin/main', 'merge') +
  rec('cccccccc', 'aaaaaaaa', 'origin/only-remote', 'side') +
  rec('bbbbbbbb', 'aaaaaaaa', 'tag: v1', 'work') +
  rec('aaaaaaaa', '', '', 'first')

type Ran = { exitCode?: number; stdout?: string; stderr?: string }

// git の代わり。fetch だけ、呼ぶ側が結果を決める
function world(on: On, fetch: Ran, isRepo = true) {
  const calls: string[] = []
  const toasts: string[] = []
  mock.store(on)
  mock.clock(on)
  mock.env(on, { HOME: '/home/me' })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/home/me/app' }))
  on('command.register', () => ({ value: { command: 'git-tree' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: undefined }
  })
  on('process.run', (_, e) => {
    const a = e.argv.join(' ')
    calls.push(a)
    const r: Ran = !isRepo
      ? { exitCode: 128, stderr: 'fatal: not a git repository' }
      : a.includes(' fetch ')
        ? fetch
        : a.endsWith('--show-toplevel')
          ? { stdout: '/home/me/app\n' }
          : a.endsWith('@{u}') && a.includes('--symbolic-full-name')
            ? { stdout: 'origin/main\n' }
            : a.endsWith('--abbrev-ref HEAD') || a.includes(' for-each-ref ')
              ? { stdout: 'main\n' }
              : a.endsWith(' remote')
                ? { stdout: 'origin\n' }
                : a.includes(' rev-list ')
                  ? { stdout: '2\t1\n' }
                  : a.includes(' log ')
                    ? { stdout: LOG }
                    : { exitCode: 1, stderr: `試験が知らない git: ${a}` }
    return {
      value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...r },
    }
  })
  return { calls, toasts }
}

test('履歴を読んで、枝分かれを 2 列に置く', () => {
  const commits = parseLog(LOG)
  expect(commits.length).toBe(4)
  expect(commits[0]?.parents).toEqual(['bbbbbbbb', 'cccccccc'])
  const l = layout(commits)
  expect(l.nodes.length).toBe(4)
  expect(l.width).toBe(2)
  // 根は 1 つの列に戻る
  expect(l.nodes[3]?.col).toBe(0)
})

test('リモートにだけある枝は ☁ つき', () => {
  expect(chips('origin/only-remote', 'main', ['main'], ['origin'])[0]?.text).toBe('☁ origin/only-remote')
  expect(chips('origin/main', 'main', ['main'], ['origin'])[0]?.text).toBe('origin/main')
})

test('パネルに、リポ・上流との差・グラフが出る', async ($, on) => {
  const { calls } = world(on, {})
  await $.session.start({ cwd: '/home/me/app', surface: 'desktop', isInteractive: true })

  const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await desk.find({ type: 'Text', text: '~/app' })).toBeDefined()
  expect(await desk.find({ type: 'Text', text: 'origin/main より ↑2 ↓1' })).toBeDefined()
  expect(await desk.find({ type: 'Text', text: /に取得/ })).toBeDefined()
  const svg = String((await desk.find({ type: 'Svg' }))?.props.source)
  expect(svg).toContain('☁ origin/only-remote')
  expect(svg.split('<circle').length - 1).toBe(4)
  await desk.unmount()

  // 読むだけ: fetch のほかに、リポを変える git を打たない
  expect(calls.some(c => c.includes(' fetch '))).toBe(true)
  expect(calls.filter(c => / (merge|pull|checkout|switch|reset|push|commit|rebase) /.test(`${c} `))).toEqual([])
})

test('fetch が失敗しても、図は残り、失敗と書く', async ($, on) => {
  world(on, { exitCode: 128, stderr: 'fatal: could not read Username' })
  await $.session.start({ cwd: '/home/me/app', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'fetch 失敗: fatal: could not read Username' })).toBeDefined()
  expect(await ui.find({ type: 'Svg' })).toBeDefined()
  await ui.unmount()
})

test('リポでない場所では、案内が出て、違うパスは断る', async ($, on) => {
  const { toasts } = world(on, {}, false)
  await $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '上の欄にリポのパスを入れてください。' })).toBeDefined()
  await ui.input({ key: 'repo-path', text: '/tmp/none' })
  expect(toasts).toEqual(['/tmp/none: git のリポジトリではありません'])
  await ui.unmount()
})
