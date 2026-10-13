/**
 * @file Execute Minecraft commands from Node via the e2ee-agent socket.
 *
 * Hard cut from the ProbeZS RMI bridge (plan
 * docs/superpowers/plans/2026-10-08-agent-simplify-125-gson.md):
 * one line-JSON round-trip per command, no javac/java spawn, no log
 * polling, no sender.zs. `run-cmd.ts` and other callers are unchanged —
 * `execCmd` keeps its signature and return shape.
 *
 * Round-trip:
 *   1. Ensure a world is loaded (log check; socket `join` from main menu).
 *   2. Send `{"cmd":"cmd","text":"/<command>"}` to 127.0.0.1:6488.
 *   3. The mod runs it on the server thread and returns captured output.
 */

import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { execCmd as socketExecCmd, sendCommand, state as agentState, type AgentState } from '../../mc-tools/packages/agent/src/index.ts'
import { appendAutomationLog } from '../../mc-tools/packages/reducer/src/core/automationLog.ts'
import { extractMissingIds, hasReadyAfterDisconnect, sliceCurrentAttempt } from '../../mc-tools/packages/reducer/src/launcher/monitor.ts'
import { inspectAgentLease, readAgentLease, touchAgentLeaseIfOwned } from '../../mc-tools/packages/reducer/src/session/agentLease.ts'

// ── Config ──────────────────────────────────────────────────

const CWD = process.cwd()
const DEBUG_LOG = join(CWD, 'logs', 'debug.log')

/** Read a positive-integer env override, else the fallback. */
function envInt(name: string, fallback: number): number {
  const v = Number(process.env[name])
  return Number.isFinite(v) && v > 0 ? v : fallback
}

// Socket timeout per command. Binding timeout for slow commands like
// `ct reload`. Override per-run with E2EE_CMD_TIMEOUT_MS.
const DEFAULT_CMD_TIMEOUT_MS = envInt('E2EE_CMD_TIMEOUT_MS', 180_000)

// Max time to wait for a headless join to reach "joined the game".
// Override with E2EE_JOIN_TIMEOUT_MS.
const JOIN_WAIT_MS = envInt('E2EE_JOIN_TIMEOUT_MS', 120_000)

// ── Public types ────────────────────────────────────────────

export interface ExecOptions {
  /** Socket timeout in ms (default 180000, or $E2EE_CMD_TIMEOUT_MS). */
  waitMs?        : number
  /** Poll interval in ms for join-wait (default 500). */
  pollIntervalMs?: number
  /** Emit diagnostics to stderr. */
  debug?         : boolean
}

export interface CmdResult {
  /** The command that ran, normalized with a leading `/`. */
  command     : string
  /** Short id used to correlate the reply. */
  uuid        : string
  /** true when the mod ran the command without error. */
  ok          : boolean
  /** Full reply text (same as output on the socket path). */
  reply       : string
  /** Captured command output text. */
  output      : string
  /** Wall-clock duration in ms. */
  ms          : number
  /** Latest client telemetry snapshot (gameplay, mouse mode, temp screenshot). */
  clientState?: AgentState | null
}

// ── Server/world readiness check (log-based, unchanged) ─────

function fileSize(p: string): number {
  try {
    return statSync(p).size
  }
  catch {
    return 0
  }
}

/** Read bytes [start, end) as UTF-8. Returns '' on any error or empty range. */
function readSlice(path: string, start: number, end: number): string {
  if (end <= start) return ''
  let fd: number | undefined
  try {
    fd = openSync(path, 'r')
    const len = end - start
    const buf = Buffer.alloc(len)
    const n = readSync(fd as number, buf, 0, len, start)
    return buf.toString('utf8', 0, n)
  }
  catch {
    return ''
  }
  finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** Search for `pattern` reading from the end of the file (up to 10 MB). */
function searchFromEnd(filePath: string, pattern: RegExp): boolean {
  const CHUNK = 64 * 1024
  const MAX_READ = 10 * 1024 * 1024
  const size = fileSize(filePath)
  if (!size) return false
  let pos = size
  while (pos > 0) {
    const start = Math.max(0, pos - CHUNK)
    const slice = readSlice(filePath, start, pos)
    if (pattern.test(slice)) return true
    pos = Math.max(0, start - 512) // 512B overlap to avoid splitting match at boundary
    if (size - start >= MAX_READ) break
  }
  return false
}

// ── Log timestamp helpers ──────────────────────────────────

const LOGS = () => [join(CWD, 'logs', 'latest.log'), DEBUG_LOG]

const TIMESTAMP = /^\[(\d{2}:\d{2}:\d{2})\]/

/**
 * Oldest `[HH:MM:SS]` in the file. Scans forward instead of trusting line 1 —
 * a log can open with a banner or a continuation line carried over from a
 * previous run.
 */
function firstTimestamp(filePath: string): string | null {
  const size = fileSize(filePath)
  if (!size) return null
  for (const line of readSlice(filePath, 0, Math.min(64 * 1024, size)).split('\n')) {
    const m = line.match(TIMESTAMP)
    if (m) return m[1]
  }
  return null
}
/**
 * Newest `[HH:MM:SS]` in the file, walking backwards until one is found. The
 * tail is very often a stacktrace, an ASCII table or another continuation line
 * with no timestamp of its own, and a single log line can be larger than one
 * chunk — both used to yield "??" in the still-loading message.
 */
function lastTimestamp(filePath: string): string | null {
  const CHUNK = 64 * 1024
  const MAX_READ = 4 * 1024 * 1024
  const size = fileSize(filePath)
  if (!size) return null
  let pos = size
  while (pos > 0 && size - pos < MAX_READ) {
    const start = Math.max(0, pos - CHUNK)
    const lines = readSlice(filePath, start, pos).split('\n')
    if (start > 0) lines.shift() // leading line is truncated — it continues before `start`
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i].match(TIMESTAMP)
      if (m) return m[1]
    }
    pos = start
  }
  return null
}
function formatDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return s ? `${m}m ${s.toString().padStart(2, '0')}s` : `${m}m`
}
function logBoundaryTimestamps(): { first: string | null, duration: string | null } {
  let partial: { first: string | null, duration: string | null } = { first: null, duration: null }
  for (const lp of LOGS()) {
    if (!existsSync(lp)) continue
    const first = firstTimestamp(lp)
    const last = lastTimestamp(lp)
    if (first && last) {
      const [fh, fm, fs] = first.split(':').map(Number)
      const [lh, lm, ls] = last.split(':').map(Number)
      let diff = (lh * 3600 + lm * 60 + ls) - (fh * 3600 + fm * 60 + fs)
      if (diff < 0) diff += 86400
      return { first, duration: formatDuration(diff) }
    }
    // Keep looking in the other log — it may still yield a full pair.
    if (first && !partial.first) partial = { first, duration: null }
  }
  return partial
}

const JOIN_RE = /joined the game/
const MISSING_RE = /saved with mod .* appears to be missing|Unidentified mapping from registry|Registry (?:Block|Item): Found a missing id from the world/i
const LOADING_SCREENS = new Set(['GuiScreenWorking', 'GuiDownloadTerrain', 'GuiConnecting'])

let warnedLease = false
let lastPrintedNotice: string | null = null

function readTail(filePath: string, maxBytes = 2 * 1024 * 1024): string {
  const size = fileSize(filePath)
  if (!size) return ''
  return readSlice(filePath, Math.max(0, size - maxBytes), size)
}

function maybeWarnForeignLease(): void {
  if (warnedLease) return
  warnedLease = true
  const insp = inspectAgentLease({ gameDir: CWD, isServer: false, liveGamePid: null, gameRunning: true })
  if (insp.foreign && insp.warning) {
    console.error(`[probezs] ⚠ ${insp.warning}`)
    appendAutomationLog(CWD, 'lease_conflict', {
      command     : 'mc-cmd',
      isServer    : false,
      mutating    : false,
      blocked     : false,
      foreignOwner: insp.lease?.ownerId ?? null,
      foreignCmd  : insp.lease?.command ?? null,
    })
  }
  else {
    touchAgentLeaseIfOwned({ gameDir: CWD, isServer: false, command: 'mc-cmd' })
  }
}

function maybeEmitNotice(st: AgentState | null): void {
  if (!st?.notice || st.notice === lastPrintedNotice) return
  lastPrintedNotice = st.notice
  console.error(`[e2ee-agent] note: ${st.notice}`)
}

/** Query live client telemetry (with screenshot by default). Returns null if socket unreachable. */
export async function getClientState(shot = true): Promise<AgentState | null> {
  try {
    return await agentState({ timeoutMs: 2500, shot })
  }
  catch {
    return null
  }
}

/** True if the current boot has a world loaded without a subsequent disconnect/server stop. */
function isWorldLoaded(): boolean {
  for (const lp of LOGS()) {
    if (!existsSync(lp)) continue
    const tail = readTail(lp, 4 * 1024 * 1024)
    if (tail && hasReadyAfterDisconnect(tail, JOIN_RE)) return true
  }
  return false
}

/** Detect missing-registry-entry stall in the current boot's log tail. */
function findMissingIdStallInLog(): string | null {
  for (const lp of [DEBUG_LOG, join(CWD, 'logs', 'latest.log')]) {
    if (!existsSync(lp)) continue
    const tail = readTail(lp, 2 * 1024 * 1024)
    if (!tail) continue
    const currentBoot = sliceCurrentAttempt(tail, JOIN_RE)
    if (MISSING_RE.test(currentBoot)) {
      const ids = extractMissingIds(currentBoot)
      return ids.length
        ? `Client stalled at GuiConfirmation (missing registry IDs: ${ids.slice(0, 8).join(', ')})`
        : 'Client stalled at GuiConfirmation (missing registry entries/mods)'
    }
  }
  return null
}

/** True once FML finished loading mods (game at least at the main menu). */
function isFmlLoaded(): boolean {
  for (const lp of LOGS()) {
    if (existsSync(lp) && searchFromEnd(lp, /Forge Mod Loader has successfully loaded/)) return true
  }
  return false
}

/**
 * Ensure a world is loaded and the server is ready for commands. Queries live
 * `e2ee-agent` state first, then falls back to log-ordered checks.
 */
async function ensureWorldLoaded(options: ExecOptions = {}): Promise<void> {
  const st = await getClientState(false)
  if (st) {
    if (st.screen === 'GuiConfirmation' || st.screen === 'GuiNotification') {
      throw new Error(
        `Client is blocked on ${st.screen}: ${st.notice ?? 'missing registry entries'}`
      )
    }
    if (st.screen === 'GuiDisconnected') {
      throw new Error(
        'Client is on GuiDisconnected (integrated server stopped/disconnected)'
      )
    }
    maybeEmitNotice(st)
    if (st.inWorld && !LOADING_SCREENS.has(st.screen)) {
      if (st.gameplay === 'stalled') {
        throw new Error(`Client thread is stalled in world (${st.screen})`)
      }
      return
    }
    if (!st.fmlLoaded) {
      const { first, duration } = logBoundaryTimestamps()
      throw new Error(
        `Minecraft is still loading — with ${first ? `${first}` : '??'} and already ${duration ? `${duration}` : '??'}`
      )
    }
    if (LOADING_SCREENS.has(st.screen) || st.autoJoin === 'joining' || st.autoJoin === 'pending') {
      await waitForWorldInGame(st.autoJoinWorld || 'world', options)
      return
    }
    if (st.screen === 'none') {
      throw new Error('Minecraft is still loading (waiting for main menu)')
    }
    await ensureJoined(options)
    return
  }

  const launchAt = readAgentLease(CWD)?.launchedAt ?? 0
  let dbgMtime = 0
  try {
    dbgMtime = statSync(DEBUG_LOG).mtimeMs
  }
  catch { /* ignore */ }
  if (launchAt > 0 && dbgMtime < launchAt) {
    throw new Error('Minecraft is still loading (waiting for new boot log)')
  }

  if (isWorldLoaded()) return

  if (dbgMtime > 0 && Date.now() - dbgMtime >= 8000) {
    const stall = findMissingIdStallInLog()
    if (stall) throw new Error(stall)
  }

  if (!isFmlLoaded()) {
    const { first, duration } = logBoundaryTimestamps()
    throw new Error(
      `Minecraft is still loading — with ${first ? `${first}` : '??'} and already ${duration ? `${duration}` : '??'}`
    )
  }

  // At the main menu with no world — join the launch-time world over socket.
  await ensureJoined(options)
}

/** Join the target world via socket and wait for a live player state. */
async function ensureJoined(options: ExecOptions = {}): Promise<void> {
  const { debug = false } = options
  // Empty world = let the mod use its own boot world (armed countdown or
  // e2ee-world.txt), so an early join cannot hijack the reducer-selected
  // save. E2EE_FORCE_WORLD still wins when set. TEST_EMPTY is only a
  // fallback for a mod that has no world source at all.
  const explicit = process.env.E2EE_FORCE_WORLD || ''
  let join = await sendCommand({ cmd: 'join', world: explicit }, { timeoutMs: 30_000 })
  if (!explicit && !join?.ok && join?.err === 'no world') {
    join = await sendCommand({ cmd: 'join', world: 'TEST_EMPTY' }, { timeoutMs: 30_000 })
  }
  const world = join?.world ?? (explicit || 'TEST_EMPTY')
  if (debug) console.error(`[probezs] join ${world || '(boot world)'} -> ${JSON.stringify(join).slice(0, 120)}`)
  if (!join?.ok) throw new Error(`Socket join ${world} refused: ${JSON.stringify(join).slice(0, 200)}`)

  await waitForWorldInGame(world, options)
}

async function waitForWorldInGame(world: string, options: ExecOptions = {}): Promise<void> {
  const { pollIntervalMs = 500 } = options
  const deadline = Date.now() + JOIN_WAIT_MS
  let lastProcCheckAt = 0
  while (Date.now() < deadline) {
    const st = await getClientState(false)
    if (st) {
      if (st.screen === 'GuiConfirmation' || st.screen === 'GuiNotification') {
        throw new Error(`Join ${world} stalled at ${st.screen}: ${st.notice ?? 'missing registry entries'}`)
      }
      if (st.screen === 'GuiDisconnected') {
        throw new Error(`Join ${world} disconnected (GuiDisconnected)`)
      }
      if (st.autoJoin === 'failed') {
        throw new Error(`Join ${world} failed/aborted at ${st.screen}`)
      }
      maybeEmitNotice(st)
      if (st.inWorld && !LOADING_SCREENS.has(st.screen) && st.gameplay !== 'stalled') return
    }
    else {
      const now = Date.now()
      if (now - lastProcCheckAt >= 4000) {
        lastProcCheckAt = now
        if (!isMinecraftRunning()) {
          throw new Error(`Minecraft exited while joining ${world}`)
        }
      }
      let dbgMtime = 0
      try {
        dbgMtime = statSync(DEBUG_LOG).mtimeMs
      }
      catch { /* ignore */ }
      if (dbgMtime > 0 && now - dbgMtime >= 8000) {
        const stall = findMissingIdStallInLog()
        if (stall) throw new Error(stall)
      }
    }
    await sleep(pollIntervalMs)
  }
  throw new Error(`Join ${world} did not reach a live player within ${JOIN_WAIT_MS}ms`)
}

// ── Process check ───────────────────────────────────────────

function isClientCmdline(lower: string, requireJava = false): boolean {
  const lines = lower.split(/\r?\n/)
  for (const line of lines) {
    if (!line.trim()) continue
    if (requireJava && !line.includes('java')) continue
    if (line.includes('mctools.reducer.server')) continue
    if (line.includes('minecraft') || line.includes('forge') || line.includes('launchwrapper')) return true
  }
  return false
}

function isMinecraftRunning(): boolean {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          "Get-CimInstance Win32_Process -Filter \"Name='java.exe' or Name='javaw.exe'\" | Select-Object -ExpandProperty CommandLine",
        ],
        { encoding: 'utf8', stdio: 'pipe', timeout: 8000 },
      )
      return isClientCmdline(out.toLowerCase())
    }
    else {
      const out = execFileSync('ps', ['-ef'], { encoding: 'utf8', stdio: 'pipe' })
      return isClientCmdline(out.toLowerCase(), true)
    }
  }
  catch {
    return true // Assume running if check fails to avoid false positive blocking
  }
}

// ── Socket availability ─────────────────────────────────────
// Kept under the old name so existing callers keep working.

export interface WaitForRmiOptions {
  /** Max time to wait for the socket to answer, in ms (default 120_000). */
  rmiWaitMs?     : number
  /** Poll interval in ms (default 250). */
  pollIntervalMs?: number
  /** Emit diagnostics to stderr. */
  debug?         : boolean
}

/**
 * Wait until the e2ee-agent socket answers ping (Minecraft loaded, at main
 * menu — NOT waiting for a world to be loaded). Throws on timeout.
 */
export async function waitForRmi(options: WaitForRmiOptions = {}): Promise<void> {
  if (!isMinecraftRunning()) {
    throw new Error('Minecraft instance is not running. Start the game first.')
  }
  const { rmiWaitMs = 120_000, pollIntervalMs = 250, debug = false } = options
  const deadline = Date.now() + rmiWaitMs
  while (Date.now() < deadline) {
    try {
      const r: any = await sendCommand({ cmd: 'ping' }, { timeoutMs: 3000 })
      if (r?.ok) {
        if (debug) console.error('[probezs] socket reachable')
        return
      }
    }
    catch {
      if (debug) console.error('[probezs] waiting for socket...')
    }
    await sleep(pollIntervalMs)
  }
  throw new Error(`e2ee-agent socket did not answer within ${rmiWaitMs}ms`)
}

// ── Public API ──────────────────────────────────────────────

/** Run a single Minecraft command and resolve with its result. */
export async function execCmd(cmd: string, options: ExecOptions = {}): Promise<CmdResult> {
  if (!isMinecraftRunning()) {
    throw new Error('Minecraft instance is not running. Start the game first.')
  }

  maybeWarnForeignLease()
  await ensureWorldLoaded(options)

  const { waitMs = DEFAULT_CMD_TIMEOUT_MS } = options
  const res = await socketExecCmd(cmd, { timeoutMs: waitMs })
  const clientState = await getClientState(true)
  maybeEmitNotice(clientState)
  appendAutomationLog(CWD, 'mc_cmd', {
    command : res.command,
    ok      : res.ok,
    ms      : Math.round(res.ms),
    screen  : clientState?.screen ?? null,
    gameplay: clientState?.gameplay ?? null,
    mouse   : clientState?.mouseMode ?? null,
  })
  return { ...res, clientState }
}

/** Run commands in order, stopping at the first failure. Returns results so far. */
export async function execCmds(cmds: string[], options: ExecOptions = {}): Promise<CmdResult[]> {
  const results: CmdResult[] = []
  for (const cmd of cmds) {
    const result = await execCmd(cmd, options)
    results.push(result)
    if (!result.ok) break
  }
  return results
}

// ── Misc ────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
