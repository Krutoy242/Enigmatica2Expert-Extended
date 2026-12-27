import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import {
  checkUnpushedDuplicate,
  findUnpushedDuplicate,
  isGitOperationInProgress,
  normalizeSubject,
} from '../../../dev/hooks/commit-dup.mjs'
import { lintCommit } from '../../../dev/hooks/commit-lint.mjs'

const tempDirs: string[] = []
const emptyConfigDir = mkdtempSync(join(tmpdir(), 'e2ee-gitconfig-'))
const emptyConfigPath = join(emptyConfigDir, 'gitconfig')
writeFileSync(emptyConfigPath, '')

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function cleanGitEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.toUpperCase().startsWith('GIT_') && value !== undefined) env[key] = value
  }
  return {
    ...env,
    GIT_CONFIG_GLOBAL  : emptyConfigPath,
    GIT_CONFIG_NOSYSTEM: '1',
    ...extra,
  }
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, env: cleanGitEnv(), encoding: 'utf8' }).trim()
}

function initRepo(cwd: string): void {
  git(cwd, ['init', '-b', 'master'])
  git(cwd, ['config', 'user.email', 'test@example.com'])
  git(cwd, ['config', 'user.name', 'Test User'])
}

function commitEmpty(cwd: string, message: string): string {
  git(cwd, ['commit', '--allow-empty', '-m', message])
  return git(cwd, ['rev-parse', '--short', 'HEAD'])
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

afterAll(() => {
  rmSync(emptyConfigDir, { recursive: true, force: true })
})

describe('commit-dup unit', () => {
  it('normalizes emoji variation selectors and stray space after emoji while preserving type/scope', () => {
    expect(normalizeSubject('build(agent): 🤖 improve harnesses'))
      .toBe('build(agent): 🤖improve harnesses')
    expect(normalizeSubject('fix(foo): ✏\uFE0F fix bug'))
      .toBe('fix(foo): ✏fix bug')
    expect(normalizeSubject('fix(a): 🔧do thing'))
      .not.toBe(normalizeSubject('fix(b): 🔧do thing'))
  })

  it('matches oldest unpushed non-fixup commit and ignores fixup candidates', () => {
    const commits = [
      { hash: 'aaa1111', subject: 'build(agent): 🤖improve harnesses', isHead: true },
      { hash: 'bbb2222', subject: 'fixup! build(agent): 🤖improve harnesses', isHead: false },
      { hash: 'ccc3333', subject: 'build(agent): 🤖improve harnesses', isHead: false },
    ]
    const match = findUnpushedDuplicate('build(agent): 🤖 improve harnesses', commits)
    expect(match).toEqual({
      target     : commits[2],
      count      : 2,
      matchesHead: true,
    })
  })

  it('allows autosquash-prefixed commits and distinct types or scopes', () => {
    const commits = [
      { hash: 'aaa1111', subject: 'build(agent): 🤖improve harnesses', isHead: true },
    ]
    expect(findUnpushedDuplicate('fixup! build(agent): 🤖improve harnesses', commits)).toBeNull()
    expect(findUnpushedDuplicate('squash! build(agent): 🤖improve harnesses', commits)).toBeNull()
    expect(findUnpushedDuplicate('amend! build(agent): 🤖improve harnesses', commits)).toBeNull()
    expect(findUnpushedDuplicate('reword! build(agent): 🤖improve harnesses', commits)).toBeNull()
    expect(findUnpushedDuplicate('chore(agent): 🤖improve harnesses', commits)).toBeNull()
    expect(findUnpushedDuplicate('build(ci): 🤖improve harnesses', commits)).toBeNull()
    expect(findUnpushedDuplicate('fixup! ', [{ hash: 'aaa1111', subject: 'fixup! ', isHead: true }])).not.toBeNull()
  })

  it('rejects malformed autosquash prefixes in lintCommit while skipping valid ones', () => {
    expect(lintCommit('fixup! build(agent): 🤖improve harnesses').skipped).toBe(true)
    expect(lintCommit('reword! build(agent): 🤖improve harnesses').skipped).toBe(true)

    const noSpace = lintCommit('fixup!build(agent): 🤖improve harnesses')
    expect(noSpace.skipped).toBe(false)
    expect(noSpace.errors.length).toBeGreaterThan(0)

    const bare = lintCommit('fixup!')
    expect(bare.skipped).toBe(false)
    expect(bare.errors.length).toBeGreaterThan(0)
  })
})

describe('commit-dup git integration', () => {
  it('blocks exact and normalized duplicates of unpushed commits, allows pushed ones', async () => {
    const remote = makeTempDir('e2ee-remote-')
    git(remote, ['init', '--bare', '-b', 'master'])

    const repo = makeTempDir('e2ee-repo-')
    initRepo(repo)
    git(repo, ['remote', 'add', 'origin', remote])

    commitEmpty(repo, 'build(agent): 🤖pushed subject')
    git(repo, ['push', '-u', 'origin', 'master'])

    const unpushedHash = commitEmpty(repo, 'build(agent): 🤖improve harnesses')
    const otherRemote = makeTempDir('e2ee-other-')
    git(otherRemote, ['init', '--bare', '-b', 'master'])
    git(repo, ['remote', 'add', 'other', otherRemote])
    git(repo, ['push', 'other', 'master'])

    expect(await checkUnpushedDuplicate('build(agent): 🤖pushed subject', { cwd: repo, env: cleanGitEnv() })).toBeNull()
    expect(await checkUnpushedDuplicate('fixup! build(agent): 🤖improve harnesses', { cwd: repo, env: cleanGitEnv() })).toBeNull()

    const dup = await checkUnpushedDuplicate('build(agent): 🤖 improve harnesses', { cwd: repo, env: cleanGitEnv() })
    expect(dup?.target.hash).toBe(unpushedHash)
    expect(dup?.target.subject).toBe('build(agent): 🤖improve harnesses')
    expect(dup?.matchesHead).toBe(true)

    commitEmpty(repo, 'chore: 🧱unrelated head commit')
    const nonHeadDup = await checkUnpushedDuplicate('build(agent): 🤖improve harnesses', { cwd: repo, env: cleanGitEnv() })
    expect(nonHeadDup?.target.hash).toBe(unpushedHash)
    expect(nonHeadDup?.matchesHead).toBe(false)
  })

  it('blocks duplicates on an untracked branch without upstream', async () => {
    const repo = makeTempDir('e2ee-untracked-')
    initRepo(repo)
    const hash = commitEmpty(repo, 'feat: ✨add cool thing')

    const dup = await checkUnpushedDuplicate('feat: ✨add cool thing', { cwd: repo, env: cleanGitEnv() })
    expect(dup?.target.hash).toBe(hash)
  })

  it('fails open on unborn HEAD and non-git directories', async () => {
    const unborn = makeTempDir('e2ee-unborn-')
    initRepo(unborn)
    expect(await checkUnpushedDuplicate('feat: ✨initial commit', { cwd: unborn, env: cleanGitEnv() })).toBeNull()

    const notGit = makeTempDir('e2ee-nogit-')
    expect(await checkUnpushedDuplicate('feat: ✨initial commit', { cwd: notGit, env: cleanGitEnv() })).toBeNull()
  })

  it('skips checks during rebase-merge, MERGE_HEAD, and GIT_REFLOG_ACTION=rebase (including from subdirs)', async () => {
    const repo = makeTempDir('e2ee-state-')
    initRepo(repo)
    commitEmpty(repo, 'build(agent): 🤖improve harnesses')

    const nested = join(repo, 'a', 'b')
    mkdirSync(nested, { recursive: true })

    expect(isGitOperationInProgress({ cwd: repo, env: cleanGitEnv({ GIT_REFLOG_ACTION: 'rebase (pick)' }) })).toBe(true)
    expect(await checkUnpushedDuplicate('build(agent): 🤖improve harnesses', {
      cwd: repo,
      env: cleanGitEnv({ GIT_REFLOG_ACTION: 'rebase (pick)' }),
    })).toBeNull()

    const rebaseDir = join(repo, '.git', 'rebase-merge')
    mkdirSync(rebaseDir, { recursive: true })
    expect(isGitOperationInProgress({ cwd: nested, env: cleanGitEnv() })).toBe(true)
    expect(await checkUnpushedDuplicate('build(agent): 🤖improve harnesses', { cwd: nested, env: cleanGitEnv() })).toBeNull()
    rmSync(rebaseDir, { recursive: true, force: true })

    writeFileSync(join(repo, '.git', 'MERGE_HEAD'), '0000000000000000000000000000000000000000\n')
    expect(isGitOperationInProgress({ cwd: repo, env: cleanGitEnv() })).toBe(true)
    expect(await checkUnpushedDuplicate('build(agent): 🤖improve harnesses', { cwd: repo, env: cleanGitEnv() })).toBeNull()
  })

  it('skips when HEAD is inside a linked worktree with rebase-merge', () => {
    const wtPath = makeTempDir('e2ee-wt-link-')
    const fakeGitDir = join(wtPath, 'actual-gitdir')
    mkdirSync(join(fakeGitDir, 'rebase-merge'), { recursive: true })
    writeFileSync(join(wtPath, '.git'), `gitdir: ${fakeGitDir}\n`)

    expect(isGitOperationInProgress({ cwd: wtPath, env: cleanGitEnv() })).toBe(true)
  })

  it('runs commit-msg.mjs end-to-end: blocks duplicates cleanly and allows fixup!', () => {
    const repo = makeTempDir('e2ee-hook-')
    initRepo(repo)
    const headHash = commitEmpty(repo, 'build(agent): 🤖improve harnesses')
    const hookScript = resolve(import.meta.dirname, '../../../dev/hooks/commit-msg.mjs')
    const msgFile = join(repo, 'COMMIT_EDITMSG')

    writeFileSync(msgFile, '# leading comment\nbuild(agent): 🤖 improve harnesses\n')
    const blockedHead = spawnSync(process.execPath, [hookScript, msgFile], {
      cwd     : repo,
      env     : cleanGitEnv({ NO_COLOR: '1' }),
      encoding: 'utf8',
    })
    expect(blockedHead.status).toBe(1)
    expect(blockedHead.stderr).toContain('fixup! build(agent): 🤖improve harnesses')
    expect(blockedHead.stderr).toContain(`git commit --fixup=${headHash}`)
    expect(blockedHead.stderr).toContain('git commit --amend --no-verify')
    expect(blockedHead.stderr).not.toContain('This line becomes a CHANGELOG bullet')

    commitEmpty(repo, 'chore: 🧱unrelated head commit')
    const blockedOlder = spawnSync(process.execPath, [hookScript, msgFile], {
      cwd     : repo,
      env     : cleanGitEnv({ NO_COLOR: '1' }),
      encoding: 'utf8',
    })
    expect(blockedOlder.status).toBe(1)
    expect(blockedOlder.stderr).toContain(`git commit --fixup=${headHash}`)
    expect(blockedOlder.stderr).not.toContain('git commit --amend --no-verify')

    writeFileSync(msgFile, 'fixup! build(agent): 🤖improve harnesses\n')
    const allowed = spawnSync(process.execPath, [hookScript, msgFile], {
      cwd     : repo,
      env     : cleanGitEnv({ NO_COLOR: '1' }),
      encoding: 'utf8',
    })
    expect(allowed.status).toBe(0)
  })
})
