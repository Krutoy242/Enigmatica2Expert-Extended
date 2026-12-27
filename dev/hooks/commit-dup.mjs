/**
 * Block unprefixed commits whose subject duplicates an unpushed commit,
 * prompting the author (or agent) to use `fixup! <subject>` instead.
 *
 * Pure ESM with zero dependencies; single `git log` spawn (~70 ms on Windows).
 */

import { execFile } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { parseHeader } from './commit-lint.mjs'

const execFileAsync = promisify(execFile)

const AUTOSQUASH_PREFIX_RE = /^(?:fixup|squash|amend|reword)! \S/
const SKIP_GIT_STATES = [
  'rebase-merge',
  'rebase-apply',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
]
const DEFAULT_LIMIT = 200
const GIT_TIMEOUT_MS = 1500

/**
 * Canonicalize a subject for duplicate detection without erasing `type(scope)`
 * differences: strip emoji variation selectors and accidental space after emoji.
 */
export function normalizeSubject(subject) {
  const trimmed = subject.trim().replace(/\uFE0F/g, '')
  const parsed = parseHeader(trimmed)
  if (!parsed) return trimmed
  const scope = parsed.scope ? `(${parsed.scope})` : ''
  const bang = parsed.breaking ? '!' : ''
  return `${parsed.type}${scope}${bang}: ${parsed.emoji}${parsed.desc.trim()}`
}

/** Resolve the active git directory (supports subdirectories, linked worktrees, and submodules). */
export function resolveGitDir({ cwd = process.cwd(), env = process.env } = {}) {
  if (env.GIT_DIR) return resolve(cwd, env.GIT_DIR)
  try {
    let dir = resolve(cwd)
    while (true) {
      const dotGit = join(dir, '.git')
      if (existsSync(dotGit)) {
        if (statSync(dotGit).isDirectory()) return dotGit
        const match = /^gitdir:(.+)$/m.exec(readFileSync(dotGit, 'utf8'))
        return match ? resolve(dir, match[1].trim()) : null
      }
      const parent = dirname(dir)
      if (parent === dir) return null
      dir = parent
    }
  }
  catch {
    return null
  }
}

/** True during rebase, merge, cherry-pick, or revert — never block git history replay. */
export function isGitOperationInProgress({ cwd = process.cwd(), env = process.env } = {}) {
  if (env.GIT_REFLOG_ACTION?.startsWith('rebase')) return true
  const gitDir = resolveGitDir({ cwd, env })
  if (!gitDir) return false
  return SKIP_GIT_STATES.some(name => existsSync(join(gitDir, name)))
}

/**
 * Find unpushed non-fixup commits matching `subject`.
 * Returns `null` when clean, or `{ target, count, matchesHead }` where `target`
 * is the oldest matching commit (matching `git rebase --autosquash`).
 */
export function findUnpushedDuplicate(subject, commits) {
  if (!subject || AUTOSQUASH_PREFIX_RE.test(subject)) return null
  const needle = normalizeSubject(subject)
  const matches = []
  for (const commit of commits) {
    if (AUTOSQUASH_PREFIX_RE.test(commit.subject)) continue
    if (normalizeSubject(commit.subject) === needle) matches.push(commit)
  }
  if (!matches.length) return null
  return {
    target     : matches[matches.length - 1],
    count      : matches.length,
    matchesHead: matches.some(c => c.isHead),
  }
}

/** Read up to `limit` unpushed commits (not on `origin`, HEAD first) in one git invocation. */
export async function readUnpushedCommits({
  cwd = process.cwd(),
  env = process.env,
  limit = DEFAULT_LIMIT,
} = {}) {
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        '--no-optional-locks',
        'log',
        '--no-show-signature',
        '--topo-order',
        '--format=%h%x00%s',
        '-n',
        String(limit),
        'HEAD',
        '--not',
        '--remotes=origin',
      ],
      { cwd, env, timeout: GIT_TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024 }
    )
    const commits = []
    for (const line of stdout.split(/\r?\n/)) {
      if (!line) continue
      const sep = line.indexOf('\0')
      if (sep === -1) continue
      commits.push({
        hash   : line.slice(0, sep),
        subject: line.slice(sep + 1),
        isHead : commits.length === 0,
      })
    }
    return commits
  }
  catch {
    return []
  }
}

/** End-to-end check for `commit-msg.mjs`. Fails open if git is unavailable or HEAD is unborn. */
export async function checkUnpushedDuplicate(subject, opts = {}) {
  if (!subject || AUTOSQUASH_PREFIX_RE.test(subject)) return null
  if (isGitOperationInProgress(opts)) return null
  const commits = await readUnpushedCommits(opts)
  return findUnpushedDuplicate(subject, commits)
}
