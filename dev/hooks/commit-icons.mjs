/**
 * Ask the globally installed `mc-icons` CLI whether `[Item Name]`s in a commit
 * message can be turned into icons, and report the ones that cannot — with the
 * exact text that would fix them.
 *
 * Never fatal: if `mc-icons` is missing (any machine without it, and CI) the
 * check quietly reports nothing.
 */

import { spawn } from 'node:child_process'
import process from 'node:process'

/** How many ways to spell one name we are willing to print. */
const MAX_HINTS = 4
const TIMEOUT_MS = 10_000

/**
 * @typedef {object} IconProblem
 * @property {string} query Reference as written, e.g. `[Scanner]`.
 * @property {string[]} hints Replacements that each resolve to exactly one item.
 * @property {number} total How many items the name could mean, `0` when unknown.
 * @property {boolean} guessed Whether the hints are near misses rather than meanings.
 */

/**
 * @param {string} message Commit message, comments already stripped.
 * @returns {Promise<IconProblem[]>} References mc-icons could not resolve on its own.
 */
export function unresolvedIcons(message) {
  return new Promise((resolve) => {
    const args = ['--check', '--json', '--modpack=e2ee', '--treshold=2', `--max-candidates=${MAX_HINTS}`]
    const child = process.platform === 'win32'
      ? spawn(`mc-icons ${args.join(' ')}`, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
      : spawn('mc-icons', args, { stdio: ['pipe', 'pipe', 'ignore'] })
    let out = ''
    let settled = false
    let timer
    const finish = (problems) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(problems)
    }
    timer = setTimeout(() => {
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true }).unref()
      }
      else {
        child.kill()
      }
      child.stdin.destroy()
      child.stdout.destroy()
      child.unref()
      finish([])
    }, TIMEOUT_MS)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.on('error', () => finish([]))
    child.on('close', (code) => {
      if (code !== 0 && !out.trimStart().startsWith('{')) {
        finish([])
        return
      }
      try {
        const parsed = JSON.parse(out)
        finish(Array.isArray(parsed?.problems) ? parsed.problems : [])
      }
      catch {
        finish([])
      }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(message)
  })
}
