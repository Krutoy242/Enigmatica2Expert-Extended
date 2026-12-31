/**
 * @file Runs every `dev:*` package script in parallel through listr2.
 *
 * Replaces the previous `concurrently` invocation. Listr2 gives us:
 *  - a live, collapsing per-task status line (last stdout/stderr line)
 *  - guaranteed visibility of failures (full captured output is replayed
 *    at the end so it isn't drowned out by interleaved success logs)
 *  - one non-zero exit code if any task fails, all tasks always run
 */

import type { ListrTask } from 'listr2'
import type { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import process from 'node:process'
import { Listr } from 'listr2'
import { isDirectRun } from './build_utils.js'
import { assessBootLog, assessCraftTweakerLog } from './runtime_guard.js'

const DEBUG_LOG_SCRIPTS = new Set(['dev:benchmark', 'dev:errors', 'dev:conflicts', 'dev:jer'])
const CT_LOG_SCRIPTS = new Set(['dev:conflicts'])

interface Failure {
  name  : string
  code  : number
  output: string
}

interface Ctx {
  failures: Failure[]
}

/** Keep failure replays readable — a single task can spew megabytes (huge ID lists, stack dumps). */
const MAX_REPLAY_LINES = 40
const MAX_LINE_CHARS = 500
const MAX_STATUS_CHARS = 160

function clamp(line: string, max: number): string {
  return line.length > max ? `${line.slice(0, max)}… (+${line.length - max} chars)` : line
}

function truncate(output: string): string {
  const lines = output.split(/\r?\n/)
  const kept = lines.slice(-MAX_REPLAY_LINES).map(l => clamp(l, MAX_LINE_CHARS))
  const hidden = lines.length - kept.length
  return (hidden > 0 ? [`… ${hidden} earlier lines hidden`, ...kept] : kept).join('\n')
}

/** Build the package-manager command for a `dev:*` script, keeping `--silent` before `run` so it is never forwarded to the script. */
export function buildDevTaskCommand(script: string): string {
  return `pnpm --silent run ${script}`
}

function hasCommandOnPath(cmd: string): boolean {
  const dirs = (process.env.PATH ?? '')
    .split(delimiter)
    .map(d => d.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
  const exts = process.platform === 'win32'
    ? (process.env.PATHEXT ?? '.CMD;.EXE;.BAT;.COM').split(';').filter(Boolean)
    : ['']
  return dirs.some(dir => exts.some((ext) => {
    const candidate = join(dir, `${cmd}${ext}`)
    try {
      if (!statSync(candidate).isFile()) return false
      if (process.platform !== 'win32') accessSync(candidate, constants.X_OK)
      return true
    }
    catch {
      return false
    }
  }))
}

async function main() {
  const pkg = JSON.parse(
    readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
  ) as { scripts: Record<string, string> }

  const devScripts = Object.keys(pkg.scripts)
    .filter(k => k.startsWith('dev:') && k !== 'dev')
    .sort()

  if (devScripts.length === 0) {
    console.error('No `dev:*` scripts found in package.json')
    process.exit(1)
  }

  const bootCheck = assessBootLog()
  const ctCheck = assessCraftTweakerLog()
  const skipped = new Set<string>()
  if (!bootCheck.isFullCleanBoot) {
    for (const s of DEBUG_LOG_SCRIPTS) skipped.add(s)
    console.warn(`warn: logs/debug.log is not a full clean boot (${bootCheck.reasons.join('; ')}) — skipping ${[...DEBUG_LOG_SCRIPTS].join(', ')}.`)
  }
  if (!ctCheck.isHealthy) {
    for (const s of CT_LOG_SCRIPTS) skipped.add(s)
    console.warn(`warn: crafttweaker.log is unhealthy (${ctCheck.reasons.join('; ')}) — skipping ${[...CT_LOG_SCRIPTS].join(', ')}.`)
  }
  if (!skipped.has('dev:benchmark') && !hasCommandOnPath('mc-benchmark')) {
    skipped.add('dev:benchmark')
    console.warn('warn: mc-benchmark not found on PATH — skipping dev:benchmark (install with: pnpm add -g mc-benchmark).')
  }

  const tasks: ListrTask<Ctx>[] = devScripts
    .filter(script => !skipped.has(script))
    .map((script) => {
      const title = script.slice('dev:'.length)
      return {
        title,
        task: async (ctx, task) => new Promise<void>((resolve, reject) => {
          const child = spawn(buildDevTaskCommand(script), {
            shell: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env  : { ...process.env, FORCE_COLOR: '1' },
          })

          const buffer: string[] = []
          const onChunk = (chunk: Buffer) => {
            const text = chunk.toString()
            buffer.push(text)
            const lastLine = text
              .split(/\r?\n/)
              .map(l => l.trim())
              .filter(Boolean)
              .pop()
            if (lastLine) task.output = clamp(lastLine, MAX_STATUS_CHARS)
          }

          child.stdout?.on('data', onChunk)
          child.stderr?.on('data', onChunk)

          child.on('error', (err) => {
            ctx.failures.push({ name: title, code: -1, output: String(err) })
            reject(err)
          })

          child.on('close', (code) => {
            if (code !== 0) {
              ctx.failures.push({
                name  : title,
                code  : code ?? -1,
                output: buffer.join('').trim() || `(no output — re-run "pnpm run ${script}" to inspect)`,
              })
              reject(new Error(`exited with code ${code}`))
              return
            }
            resolve()
          })
        }),
      }
    })

  const runner = new Listr<Ctx>(tasks, {
    concurrent     : true,
    exitOnError    : false,
    ctx            : { failures: [] },
    rendererOptions: {
      collapseErrors  : true,
      showErrorMessage: false,
      suffixSkips     : false,
    },
  })

  const ctx = await runner.run()

  if (ctx.failures.length > 0) {
    console.error('')
    for (const f of ctx.failures) {
      console.error(`\n──── ${f.name} (exit ${f.code}) ────`)
      console.error(truncate(f.output))
    }
    console.error(`\n${ctx.failures.length} of ${tasks.length} dev tasks failed.`)
    process.exit(1)
  }
}

if (isDirectRun(import.meta.url)) {
  void main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
