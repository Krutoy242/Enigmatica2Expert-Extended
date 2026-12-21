/**
 * Read commit subjects of a pull request and maintain one advisory comment.
 * Runs directly on Node 26 with zero npm dependencies.
 */

import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { lintCommit, TYPES } from '../../../dev/hooks/commit-lint.mjs'
import {
  createGitHubClient,
  findMarkedComment,
  parsePositiveInt,
  parseRepo,
} from './github-api.ts'
import type { GitHubClient } from './github-api.ts'

export const MARKER = '<!-- commit-lint -->'
const MAX_COMMENT_LENGTH = 60000

export interface PrCommit {
  sha    : string
  message: string
}

export interface ReviewedCommit extends PrCommit {
  skipped : boolean
  errors  : string[]
  warnings: string[]
}

export function firstLine(text: string): string {
  const line = (text.split('\n')[0] ?? '').trim()
  return line.length > 500 ? `${line.slice(0, 497)}…` : line
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>]/g, (char) => {
    if (char === '&') return '&amp;'
    return char === '<' ? '&lt;' : '&gt;'
  })
}

/** Pick a backtick fence longer than any run inside `lines`. */
function codeFence(lines: string[]): string {
  let maxRun = 2
  for (const line of lines) {
    for (const match of line.matchAll(/`+/g)) {
      if (match[0].length > maxRun) maxRun = match[0].length
    }
  }
  return '`'.repeat(maxRun + 1)
}

export function renderComment(reviewed: ReviewedCommit[], total: number): string {
  const lines = [
    MARKER,
    '### A note on the commit subjects',
    '',
    'Every subject line below is copied into `CHANGELOG-latest.md` word for word,',
    'and that file is what players read in the launcher when the pack updates.',
    'Nothing here blocks the merge, and a maintainer can reword a subject while squashing.',
    '',
  ]

  let renderedCount = 0
  let omittedCount = 0
  for (const commit of reviewed) {
    const entryLines = [`**\`${commit.sha.slice(0, 8)}\`** — ${escapeHtml(firstLine(commit.message))}`]
    for (const error of commit.errors) {
      const [first = '', ...example] = error.split('\n')
      entryLines.push(`- ${escapeHtml(first)}`)
      if (example.length > 0) {
        const cleaned = example.map((line) => {
          const stripped = line.replace(/^ {4}/, '')
          return stripped.length > 520 ? `${stripped.slice(0, 517)}…` : stripped
        })
        const fence = codeFence(cleaned)
        entryLines.push(`  ${fence}`, ...cleaned.map(line => `  ${line}`), `  ${fence}`)
      }
    }
    for (const warning of commit.warnings) {
      entryLines.push(`- ${escapeHtml(warning)}`)
    }
    entryLines.push('')

    const nextSize = lines.join('\n').length + entryLines.join('\n').length
    if (omittedCount > 0 || (renderedCount > 0 && nextSize > MAX_COMMENT_LENGTH)) {
      omittedCount++
      continue
    }
    lines.push(...entryLines)
    renderedCount++
  }

  if (omittedCount > 0) {
    lines.push(`_…and ${omittedCount} more commit${omittedCount === 1 ? '' : 's'} omitted (comment size limit)._`, '')
  }

  lines.push(
    '<details><summary>What the pack expects</summary>',
    '',
    '```',
    '<type>(<scope>): <emoji><what changed>',
    '',
    'fix(recipes): ✏️make [Sacred Oak Sapling] craftable without a Botania altar',
    'feat: 🔺add Bixbite gem and ore',
    'chore: 🔵mods updates',
    '```',
    '',
    `- **type** — one of \`${TYPES.join('`, `')}\`.`,
    '- **scope** — optional and free-form; use whatever names the area you touched.',
    '- **emoji** — required, and entirely your pick; it is what makes a changelog line findable.',
    '- **item names** in `[square brackets]`, so the changelog can swap them for icons.',
    '',
    'Cloning the repo and running `pnpm install` sets up a git hook that reports all of',
    'this before the commit is made.',
    '</details>',
    '',
    `<sub>${reviewed.length} of ${total} commit${total === 1 ? '' : 's'} · advisory only</sub>`
  )

  return lines.join('\n')
}

export async function readPrCommits(
  client: GitHubClient,
  owner: string,
  repo: string,
  prNumber: number
): Promise<PrCommit[]> {
  const entries = await client.listAllPages<{ sha: string, commit: { message: string } }>(
    `/repos/${owner}/${repo}/pulls/${prNumber}/commits`,
    3
  )
  return entries.map(entry => ({ sha: entry.sha, message: entry.commit.message }))
}

export async function syncComment(
  client: GitHubClient,
  owner: string,
  repo: string,
  prNumber: number,
  body: string
): Promise<'deleted' | 'updated' | 'created' | 'noop'> {
  const existing = await findMarkedComment(client, owner, repo, prNumber, MARKER)

  if (!body) {
    if (!existing) return 'noop'
    await client.rest(`/repos/${owner}/${repo}/issues/comments/${existing.id}`, {
      method: 'DELETE',
    })
    return 'deleted'
  }

  if (existing) {
    await client.rest(`/repos/${owner}/${repo}/issues/comments/${existing.id}`, {
      method : 'PATCH',
      headers: { 'content-type': 'application/json' },
      body   : JSON.stringify({ body }),
    })
    return 'updated'
  }

  await client.rest(`/repos/${owner}/${repo}/issues/${prNumber}/comments`, {
    method : 'POST',
    headers: { 'content-type': 'application/json' },
    body   : JSON.stringify({ body }),
  })
  return 'created'
}

export function reviewCommits(commits: PrCommit[]): ReviewedCommit[] {
  return commits
    .map(commit => ({ ...commit, ...lintCommit(commit.message) }))
    .filter(commit => !commit.skipped && (commit.errors.length > 0 || commit.warnings.length > 0))
}

async function main(): Promise<void> {
  const token = process.env.GITHUB_TOKEN
  const repoEnv = process.env.GITHUB_REPOSITORY
  const prRaw = process.env.PR_NUMBER
  const dryRun = process.env.DRY_RUN === 'true'

  if (!token || !repoEnv || !prRaw) {
    process.stdout.write('No token, repository, or pull request number — nothing to do.\n')
    return
  }

  const { owner, repo } = parseRepo(repoEnv)
  const prNumber = parsePositiveInt(prRaw, 'PR_NUMBER')
  const client = createGitHubClient(token)

  const commits = await readPrCommits(client, owner, repo, prNumber)
  const reviewed = reviewCommits(commits)
  process.stdout.write(`${commits.length} commit(s), ${reviewed.length} with suggestions\n`)

  const body = reviewed.length > 0 ? renderComment(reviewed, commits.length) : ''
  if (dryRun) {
    process.stdout.write(`${body || '(nothing to post)'}\n`)
    return
  }

  const action = await syncComment(client, owner, repo, prNumber, body)
  process.stdout.write(`Comment sync: ${action}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
