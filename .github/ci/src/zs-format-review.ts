/**
 * Prepare ZenScript auto-format suggestions for a pull request.
 * Usage: node .github/ci/src/zs-format-review.ts <overlay|prepare|summary>
 */

import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import {
  createGitHubClient,
  findMarkedComment,
  parsePositiveInt,
  parseRepo,
  requireEnv,
} from './github-api.ts'
import type { GitHubClient } from './github-api.ts'
import { addedLines, collectRuns, parseDiff, rebuildFile, runHash } from './zs-format-diff.ts'
import type { Run } from './zs-format-diff.ts'

const MAX_INLINE_SUGGESTIONS = 25
const MAX_FILES = 80
const MAX_COMMENT_LENGTH = 65000

const DIFF_FILE = 'zs-format.diff'
const REPORT_FILE = 'zs-format-report.json'
const MANIFEST_FILE = 'zs-format-pr-files.json'
const SUMMARY_MARKER = '<!-- zs-format-summary -->'
const LEDGER_RE = /<!-- zs-format-declined:([\w,]*) -->/

interface PrFile {
  filename: string
  status  : string
  patch?  : string
}

export interface Report {
  mode          : 'none' | 'inline' | 'summary'
  files         : string[]
  unstable      : string[]
  truncatedFiles: number
  missingPatches: string[]
  suggested     : number
  untouched     : number
  declined      : number
  ledger        : string[]
  patch         : string
}

interface ReviewContext {
  token   : string
  owner   : string
  repo    : string
  prNumber: number
  dryRun  : boolean
  client  : GitHubClient
}

let ctx: ReviewContext

async function main(): Promise<void> {
  const token = requireEnv('GITHUB_TOKEN')
  const { owner, repo } = parseRepo(requireEnv('GITHUB_REPOSITORY'))
  const prNumber = parsePositiveInt(requireEnv('PR_NUMBER'), 'PR_NUMBER')
  const dryRun = process.env.DRY_RUN === 'true'
  ctx = { token, owner, repo, prNumber, dryRun, client: createGitHubClient(token) }

  const command = process.argv[2] ?? 'prepare'
  if (command === 'overlay') await overlay()
  else if (command === 'prepare') await prepare()
  else if (command === 'summary') await summary()
  else fail(`Unknown command: ${command}`)
}

/** Write only the PR's changed `.zs` files from HEAD_SHA onto the checked-out base tree. */
async function overlay(): Promise<void> {
  const headSha = requireEnv('HEAD_SHA')
  const prFiles = await listPrZsFiles()
  writeFileSync(MANIFEST_FILE, JSON.stringify(prFiles))
  const root = resolve('.')
  const capped = new Set(prFiles.filter(f => f.status !== 'removed').slice(0, MAX_FILES).map(f => f.filename))

  const overlaid: string[] = []
  for (const file of prFiles) {
    const dest = safePath(root, file.filename)
    if (file.status === 'removed') {
      rmSync(dest, { force: true })
      overlaid.push(file.filename)
      continue
    }
    if (!capped.has(file.filename) || file.patch === undefined) continue

    const encodedPath = file.filename.split('/').map(encodeURIComponent).join('/')
    const response = await fetch(
      `https://api.github.com/repos/${ctx.owner}/${ctx.repo}/contents/${encodedPath}?ref=${encodeURIComponent(headSha)}`,
      {
        headers: {
          accept                : 'application/vnd.github.raw+json',
          authorization         : `Bearer ${ctx.token}`,
          'x-github-api-version': '2022-11-28',
        },
      }
    )
    if (!response.ok) {
      fail(`GET contents/${file.filename} → ${response.status} ${await response.text()}`)
    }
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, Buffer.from(await response.arrayBuffer()))
    overlaid.push(file.filename)
  }

  if (overlaid.length > 0) git(['add', '-A', '--', ...overlaid])
  git(['-c', 'user.name=ci', '-c', 'user.email=ci@local', 'commit', '--no-verify', '--allow-empty', '-qm', 'ci: overlay pr zs files'])
  log(`Overlaid ${overlaid.length}/${prFiles.length} .zs file(s) from ${headSha.slice(0, 8)}`)
}

async function prepare(): Promise<void> {
  const declined = new Set([...await ledgerHashes(), ...await declinedHashes()])
  const touched = await changedZsFiles(existsSync(MANIFEST_FILE) ? JSON.parse(read(MANIFEST_FILE)) as PrFile[] : undefined)
  const allPaths = [...touched.keys()]
  const files = allPaths.slice(0, MAX_FILES)
  const truncatedFiles = Math.max(0, allPaths.length - files.length)
  const missingPatches = files.filter(f => touched.get(f) === undefined)
  const formattable = files.filter(f => touched.get(f) !== undefined)

  const empty: Report = {
    mode          : 'none',
    files,
    unstable      : [],
    truncatedFiles,
    missingPatches,
    suggested     : 0,
    untouched     : 0,
    declined      : 0,
    ledger        : [...declined],
    patch         : '',
  }
  if (formattable.length === 0) return finish(empty)

  log(`Formatting ${formattable.length} changed .zs file(s)`)
  format(formattable)

  const afterFirstPass = new Map(formattable.map(f => [f, read(f)]))
  format(formattable)
  const unstable = formattable.filter(f => read(f) !== afterFirstPass.get(f))
  if (unstable.length > 0) {
    log(`Not idempotent, skipping: ${unstable.join(', ')}`)
    git(['checkout', '--', ...unstable])
  }
  cleanStrayTs(formattable)

  const stable = formattable.filter(f => !unstable.includes(f))
  const all = diffRuns(stable)
  if (all.length === 0) return finish({ ...empty, unstable })

  const isOnTouchedLine = (run: Run): boolean => {
    const lines = touched.get(run.path)
    if (!lines) return false
    for (let n = run.oldStart; n <= run.oldEnd; n++) if (lines.has(n)) return true
    return false
  }
  const keep = (run: Run): boolean => !declined.has(run.hash) && isOnTouchedLine(run)

  const untouched = all.filter(run => !isOnTouchedLine(run)).length
  const rejected = all.filter(run => declined.has(run.hash) && isOnTouchedLine(run)).length
  log(`${all.length} formatter change(s): ${untouched} outside this PR, ${rejected} previously declined`)

  if (all.length !== all.filter(keep).length) restrictTo(stable, keep)
  const runs = diffRuns(stable)
  if (runs.length === 0) {
    return finish({ ...empty, unstable, untouched, declined: rejected })
  }

  const patch = git(['-c', 'core.quotePath=false', 'diff', '--', ...stable])
  const mode = runs.length > MAX_INLINE_SUGGESTIONS ? 'summary' : 'inline'
  if (mode === 'summary') log(`${runs.length} suggestions — emitting summary patch`)

  finish({
    mode,
    files,
    unstable,
    truncatedFiles,
    missingPatches,
    suggested: runs.length,
    untouched,
    declined : rejected,
    ledger   : [...declined],
    patch,
  })
}

function diffRuns(files: string[]): Run[] {
  if (files.length === 0) return []
  return parseDiff(git(['-c', 'core.quotePath=false', 'diff', '--', ...files])).flatMap(collectRuns)
}

function restrictTo(files: string[], keep: (run: Run) => boolean): void {
  for (const file of parseDiff(git(['-c', 'core.quotePath=false', 'diff', '--', ...files]))) {
    const before = git(['show', `HEAD:${file.path}`])
    const rebuilt = rebuildFile(file, splitLines(before), keep)
    const eol = before.endsWith('\n') || read(file.path).endsWith('\n')
    writeFileSync(file.path, rebuilt.join('\n') + (eol ? '\n' : ''))
  }

  for (const file of parseDiff(git(['-c', 'core.quotePath=false', 'diff', '--', ...files]))) {
    if (!collectRuns(file).every(keep)) {
      log(`Rebuild of ${file.path} did not settle — skipping file`)
      git(['checkout', '--', file.path])
    }
  }
}

function format(files: string[]): void {
  try {
    execFileSync('pnpm', ['--reporter=default', 'exec', 'mctools-format', ...files], {
      stdio: ['ignore', 'inherit', 'inherit'],
      shell: process.platform === 'win32',
    })
  }
  catch (error) {
    const err = error as NodeJS.ErrnoException & { status?: number | null, signal?: NodeJS.Signals | null }
    if (err.code === 'ENOENT' || err.signal != null || err.status == null) {
      throw error
    }
    log(`Formatter exited non-zero, continuing with partial output: ${String(error)}`)
  }
}

function cleanStrayTs(files: string[]): void {
  for (const f of files) rmSync(`${f}.ts`, { force: true })
}

async function summary(): Promise<void> {
  const report = JSON.parse(read(REPORT_FILE)) as Report
  const existing = await findMarkedComment(ctx.client, ctx.owner, ctx.repo, ctx.prNumber, SUMMARY_MARKER)

  if (report.mode === 'none' && report.ledger.length === 0) {
    if (existing !== undefined && !ctx.dryRun) {
      await ctx.client.rest(`/repos/${ctx.owner}/${ctx.repo}/issues/comments/${existing.id}`, {
        method: 'DELETE',
      })
      log('Removed stale summary comment')
    }
    return
  }

  const body = buildSummary(report)
  if (ctx.dryRun) return log(`[dry-run] summary comment:\n${body}`)

  if (existing !== undefined) {
    await ctx.client.rest(`/repos/${ctx.owner}/${ctx.repo}/issues/comments/${existing.id}`, {
      method : 'PATCH',
      headers: { 'content-type': 'application/json' },
      body   : JSON.stringify({ body }),
    })
  }
  else {
    await ctx.client.rest(`/repos/${ctx.owner}/${ctx.repo}/issues/${ctx.prNumber}/comments`, {
      method : 'POST',
      headers: { 'content-type': 'application/json' },
      body   : JSON.stringify({ body }),
    })
  }
}

export function buildSummary(report: Report): string {
  const ledger = `<!-- zs-format-declined:${report.ledger.join(',')} -->`
  if (report.mode === 'none') {
    return [
      SUMMARY_MARKER,
      '### 🧹 ZenScript auto-format',
      '',
      'Nothing to suggest — changed `.zs` lines match project style.',
      '',
      `<sub>${plural(report.ledger.length, 'earlier suggestion')} declined and suppressed.</sub>`,
      ledger,
    ].join('\n')
  }

  const lines = [
    SUMMARY_MARKER,
    '### 🧹 ZenScript auto-format',
    '',
    'The automatic `.zs` formatter has suggestions for the lines changed here. **Advisory only — nothing blocks merge.**',
    '',
  ]

  const footer = [
    '',
    'Resolve a thread or add a 👎 to suppress a suggestion on future pushes.',
  ]
  if (report.untouched > 0) {
    footer.push('', `<sub>${plural(report.untouched, 'change')} outside PR lines skipped.</sub>`)
  }
  if (report.truncatedFiles > 0) {
    footer.push('', `<sub>${plural(report.truncatedFiles, 'file')} beyond the ${MAX_FILES}-file cap skipped.</sub>`)
  }
  if (report.missingPatches.length > 0) {
    footer.push('', `<sub>GitHub omitted diff hunks for ${plural(report.missingPatches.length, 'large file')}; those were skipped.</sub>`)
  }
  if (report.unstable.length > 0) {
    footer.push('', `⚠️ Non-idempotent formatter output skipped for: ${report.unstable.map(f => `\`${f}\``).join(', ')}.`)
  }
  if (report.declined > 0) {
    footer.push('', `<sub>${plural(report.declined, 'suggestion')} previously declined and kept hidden.</sub>`)
  }
  footer.push(
    '',
    '<sub>Add the <code>skip-format</code> label to silence this check.</sub>',
    ledger,
  )

  if (report.mode === 'inline') {
    lines.push(
      `Left ${plural(report.suggested, 'suggestion')} as review comments for one-click application.`
    )
  }
  else {
    const trimmedPatch = report.patch.replace(/\r?\n$/, '')
    let maxTicks = 2
    for (const m of trimmedPatch.matchAll(/`+/g)) {
      if (m[0].length > maxTicks) maxTicks = m[0].length
    }
    const fence = '`'.repeat(maxTicks + 1)
    let heredoc = 'PATCH'
    while (new RegExp(`^${heredoc}\\r?$`, 'm').test(trimmedPatch)) heredoc += '_'
    const patchBlock = [
      `${plural(report.suggested, 'suggestion')} — provided as a patch:`,
      '',
      '<details><summary>Apply all</summary>',
      '',
      `${fence}sh`,
      `git apply <<'${heredoc}'`,
      trimmedPatch,
      heredoc,
      fence,
      '',
      '</details>',
    ]
    if ([...lines, ...patchBlock, ...footer].join('\n').length <= MAX_COMMENT_LENGTH) {
      lines.push(...patchBlock)
    }
    else {
      lines.push(
        `${plural(report.suggested, 'suggestion')} — patch exceeds GitHub's comment size limit.`,
        'Run `pnpm prettify` locally to apply formatting.'
      )
    }
  }

  lines.push(...footer)
  return lines.join('\n')
}

async function ledgerHashes(): Promise<string[]> {
  const existing = await findMarkedComment(ctx.client, ctx.owner, ctx.repo, ctx.prNumber, SUMMARY_MARKER)
  const recorded = LEDGER_RE.exec(existing?.body ?? '')?.[1]
  return recorded ? recorded.split(',').filter(Boolean) : []
}

export function isTargetZsFile(filename: string): boolean {
  return filename.startsWith('scripts/')
    && filename.endsWith('.zs')
    && !filename.startsWith('scripts/craft/')
    && !filename.split('/').includes('..')
}

async function listPrZsFiles(): Promise<PrFile[]> {
  const batch = await ctx.client.listAllPages<PrFile>(`/repos/${ctx.owner}/${ctx.repo}/pulls/${ctx.prNumber}/files`)
  return batch.filter(f => isTargetZsFile(f.filename))
}

async function changedZsFiles(prFiles?: PrFile[]): Promise<Map<string, Set<number> | undefined>> {
  const found = new Map<string, Set<number> | undefined>()
  for (const f of prFiles ?? await listPrZsFiles()) {
    if (f.status === 'removed' || (f.patch !== undefined && !existsSync(f.filename))) continue
    found.set(f.filename, f.patch === undefined ? undefined : addedLines(f.patch))
  }
  return found
}

async function declinedHashes(): Promise<Set<string>> {
  const hashes = new Set<string>()
  const query = `
    query($owner:String!,$name:String!,$number:Int!,$cursor:String){
      repository(owner:$owner,name:$name){
        pullRequest(number:$number){
          reviewThreads(first:100,after:$cursor){
            pageInfo{ hasNextPage endCursor }
            nodes{
              isResolved
              path
              comments(first:50){
                nodes{
                  body
                  diffHunk
                  originalLine
                  originalStartLine
                  author{ login }
                  reactions(content:THUMBS_DOWN){ totalCount }
                }
              }
            }
          }
        }
      }
    }`

  let cursor: string | undefined
  for (let page = 0; page < 10; page++) {
    const data = await ctx.client.graphql<GraphqlThreads>(query, { owner: ctx.owner, name: ctx.repo, number: ctx.prNumber, cursor })
    const threads = data.repository?.pullRequest?.reviewThreads
    if (!threads) break

    for (const thread of threads.nodes) {
      const [first, ...replies] = thread.comments.nodes
      if (!first || !isBot(first.author?.login)) continue

      const thumbsDown = first.reactions.totalCount > 0
      const humanReply = replies.some(c => !isBot(c.author?.login))
      if (!thread.isResolved && !thumbsDown && !humanReply) continue

      const suggestion = extractSuggestion(first.body)
      if (suggestion !== undefined) {
        const oldLines = extractOldLines(first.diffHunk ?? '', first.originalLine, first.originalStartLine)
        hashes.add(runHash(thread.path, oldLines, suggestion))
      }
    }

    if (!threads.pageInfo.hasNextPage) break
    cursor = threads.pageInfo.endCursor
  }

  if (hashes.size > 0) log(`${hashes.size} suggestion(s) previously declined`)
  return hashes
}

function isBot(login: string | undefined): boolean {
  return login === 'github-actions' || login === 'github-actions[bot]'
}

export function extractSuggestion(body: string): string[] | undefined {
  const match = /(?:^|\r?\n)(`{3,})suggestion[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?\1[ \t]*(?:\r?\n|$)/.exec(body)
  if (!match) return undefined
  if (match[2] === undefined) return []
  return match[2].split('\n').map(line => line.replace(/\r$/, ''))
}

export function extractOldLines(
  diffHunk: string,
  originalLine?: number | null,
  originalStartLine?: number | null
): string[] {
  const headLines = diffHunk
    .split('\n')
    .map(line => line.replace(/\r$/, ''))
    .filter(line => line.startsWith(' ') || line.startsWith('+'))
  if (headLines.length === 0) return []
  const count = originalLine && originalStartLine && originalLine >= originalStartLine
    ? originalLine - originalStartLine + 1
    : 1
  return headLines.slice(-count).map(line => line.slice(1))
}

export function safePath(root: string, relPath: string): string {
  const dest = resolve(root, relPath)
  if (!dest.startsWith(`${root}${sep}`)) {
    throw new Error(`Refusing path outside repository root: ${relPath}`)
  }
  return dest
}

interface GraphqlThreads {
  repository?: {
    pullRequest?: {
      reviewThreads: {
        pageInfo: { hasNextPage: boolean, endCursor: string }
        nodes   : Array<{
          isResolved: boolean
          path      : string
          comments  : { nodes: Array<{
            body              : string
            diffHunk?         : string
            originalLine?     : number | null
            originalStartLine?: number | null
            author?           : { login: string }
            reactions         : { totalCount: number }
          }> }
        }>
      }
    }
  }
}

function finish(report: Report): void {
  writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2))
  writeFileSync(DIFF_FILE, report.mode === 'inline' ? report.patch : '')
  const out = process.env.GITHUB_OUTPUT
  if (out) appendFileSync(out, `mode=${report.mode}\ncount=${report.suggested}\n`)
  log(`mode=${report.mode} suggestions=${report.suggested} untouched=${report.untouched} `
    + `declined=${report.declined} unstable=${report.unstable.length}`)
}

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function read(file: string): string {
  return readFileSync(file, 'utf8')
}

function splitLines(content: string): string[] {
  const lines = content.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function log(message: string): void {
  process.stdout.write(`${message}\n`)
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
