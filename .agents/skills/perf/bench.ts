/**
 * @file Startup performance benchmark harness for E2E-E.
 *
 * Separates contention-resilient workload metrics (Track A: UserModeTime, GC
 * allocation churn/live set, metaspace, loaded classes, deterministic asset &
 * mixin counts) from contention-sensitive wall-clock metrics (Track B:
 * VF/UT/FML totals, phase bars, per-mod Bar Steps, CleanMix time, STW pauses,
 * KernelModeTime, page faults, RSS/Commit) and records host contention + config
 * parity verdicts (Track C).
 *
 * Usage:
 *   pnpm mc-bench preflight [--json] [--abort-on-contention]
 *   pnpm mc-bench record <label> [--gc-live] [--json]
 *   pnpm mc-bench run <label> [--runs N] [--jfr] [--gc-live] [--abort-on-contention] [--allow-tainted] [-- reducer flags...]
 *   pnpm mc-bench compare <base...> --vs <cand...> [--allow-mismatch] [--include-tainted]
 *   pnpm mc-bench jfr <file.jfr> [--top N]
 */

import { spawn, spawnSync } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import process from 'node:process'
import chalk from 'chalk'
import { execa } from 'execa'

const BENCH_DIR = 'logs/benchmarks'
const RELAUNCHER_CFG = 'config/relauncher.json'
const FLARE_CFG = 'config/flare/flare.cfg'
const PROBEZS_CFG = 'config/probezs.cfg'
const DEBUG_LOG = 'logs/debug.log'
const DEBUG_MS_LOG = 'logs/debug-ms.log'
const GC_LOG = 'logs/gc.log'
const SKIP_PRELAUNCH_FILE = 'logs/.skip-prelaunch'
const CLEANROOM_DAT = 'config/cleanroom_load_timings.dat'
const GC_FLAG_JAVA9 = '-Xlog:gc*:file=logs/gc.log:time,uptime,level,tags:filecount=0'
const JFR_OUT = 'logs/startup.jfr'
const JFR_FLAG = `-XX:StartFlightRecording=name=startup,filename=${JFR_OUT},duration=600s,dumponexit=true,settings=profile`

const HELP_TEXT = `E2E-E startup performance benchmark harness

USAGE
  pnpm mc-bench preflight [--json] [--abort-on-contention]
  pnpm mc-bench record <label> [--gc-live] [--json]
  pnpm mc-bench run <label> [--runs N] [--jfr] [--gc-live] [--abort-on-contention] [--allow-tainted] [-- reducer flags...]
  pnpm mc-bench compare <base...> --vs <cand...> [--allow-mismatch] [--include-tainted]
  pnpm mc-bench jfr <file.jfr> [--top N]

COMMANDS
  preflight Inspect host RAM, pagefile/commit, swap activity, CPU load & top processes
  record    Snapshot current logs/ (+ live process if running) without rebooting
  run       Run pre-flight, boot via \`pnpm reducer restart --menu\`, monitor host mid-run, snapshot at menu
  compare   Compare baseline vs candidate JSON snapshots with Track A/B/C, taint exclusion & parity checks
  jfr       Summarize a Java Flight Recording via JDK 25 jfr.exe

OPTIONS
  --runs N                Repeat \`run\` N times (default: 1)
  --jfr                   Temporarily inject JFR into config/relauncher.json (byte-restored on exit/signal)
  --gc-live               Run jcmd GC.run + GC.heap_info + VM.metaspace after initial RSS/perf capture
  --abort-on-contention   Abort before launching MC if pre-flight flags TAINTED (unless --allow-tainted)
  --allow-tainted         Proceed past pre-flight TAINTED verdict even with --abort-on-contention
  --include-tainted       Include TAINTED/CONTAMINATED runs in \`compare\` deltas (with warning banner)
  --allow-mismatch        Print deltas even when parity differs (warning stays visible)
  --top N                 Max lines per JFR view (default: 20)
  --json                  Emit raw JSON for \`preflight\` / \`record\` / \`run\`
  -h, --help              Show this help text`

type Verdict = 'CLEAN' | 'NOISY' | 'TAINTED' | 'CONTAMINATED' | 'UNMEASURED'
type SnapshotTiming = 'at-menu' | 'post-boot-live' | 'logs-only'

interface ProcessSample {
  name: string
  pid: number
  wsMb: number
  pmMb: number
  cpuSecDelta?: number
  cpuPct?: number
  deltaWsMb?: number
  deltaPmMb?: number
  isNew?: boolean
}

interface TaintTrigger {
  timestamp: string
  elapsedSec: number
  phase: 'preflight' | 'mid-run' | 'post-run'
  severity: 'WARN' | 'TAINTED'
  trigger: string
  metric: string
  value: number | string
  threshold: number | string
  detail?: string
  topProcess?: ProcessSample
}

interface PreflightSnapshot {
  timestamp: string
  totalRamMb: number
  freeRamMb: number
  freeRamPct: number
  commitUsedMb?: number
  commitLimitMb?: number
  commitUsedPct?: number
  pageFileAllocatedMb?: number
  pageFileUsedMb?: number
  pageFileUsedPct?: number
  pagesOutPerSec?: number
  pagesInPerSec?: number
  pageReadsPerSec?: number
  cpuLoadPct: number
  targetXmxMb?: number
  estimatedMcMb?: number
  estimatedHeadroomMb?: number
  topCpuProcesses: ProcessSample[]
  topRamProcesses: ProcessSample[]
  verdict: 'OK' | 'WARN' | 'TAINTED'
  triggers: TaintTrigger[]
}

interface GcSummary {
  collector: string
  xmxMb?: number
  compactHeaders?: boolean
  pauseCount: number
  totalPauseSec: number
  maxPauseMs: number
  meanPauseMs: number
  humongousCount: number
  evacuationFailures: number
  reclaimedMb?: number
  allocatedApproxMb?: number
  peakBeforeMb?: number
  peakLiveMb?: number
  endLiveMb?: number
  committedMaxMb?: number
}

interface ProcSnapshot {
  pid: number
  userCpuSec: number
  kernelCpuSec: number
  totalCpuSec: number
  rssMb: number
  peakRssMb?: number
  privateMb: number
  pageFaults: number
  readMb: number
  writeMb: number
}

interface LiveJvmInfo {
  gcLiveHeapMb?: number
  gcLiveRaw?: string
  metaspaceUsedMb?: number
  perf?: Record<string, unknown>
  perfNum?: {
    heapUsedMb?: number
    metaUsedMb?: number
    ccsUsedMb?: number
    bufMb?: number
    loadedClasses?: number
    jitMs?: number
  }
}

interface ContentionMetrics {
  hostCores: number
  wallSec?: number
  hostActiveCpuSec?: number
  otherCpuSec?: number
  monitorOtherCpuSec?: number
  contentionRatio?: number
  minFreeRamMb?: number
  maxCommitPct?: number
  peakPagesOutPerSec?: number
  peakPagesInPerSec?: number
  peakPageReadsPerSec?: number
  maxNonMcCpuPct?: number
  maxFreeRamDropMb?: number
  samples: number
  monitorSamples?: number
  monitorMode?: 'win32-perfcounter' | 'node-only'
  tainted?: boolean
  preflight?: PreflightSnapshot
  triggers?: TaintTrigger[]
  topCompetitors?: ProcessSample[]
  verdict: Verdict
  reasons: string[]
}

interface ParityInfo {
  gitHead: string
  gitDirty: boolean
  modCount: number
  modRosterHash: string
  jvmArgs: string
  jvmArgsNormalized: string
  xmxMb?: number
  flareActive: boolean
  jfrActive: boolean
  probeZsActive: boolean
  probeZsSec?: number
  hasGcLog: boolean
  hasDebugMs: boolean
  snapshotTiming: SnapshotTiming
}

interface BenchmarkSnapshot {
  schemaVersion: 2 | 3
  label: string
  timestamp: string
  runIndex?: number
  parity: ParityInfo
  contention: ContentionMetrics
  trackA: {
    userCpuSec?: number
    gc?: Pick<GcSummary, 'collector' | 'reclaimedMb' | 'allocatedApproxMb' | 'peakLiveMb' | 'endLiveMb' | 'humongousCount' | 'evacuationFailures'>
    gcLiveHeapMb?: number
    metaspaceUsedMb?: number
    loadedClasses?: number
    atlasWidth?: number
    atlasHeight?: number
    atlasVramMb?: number
    tconTexturesCount?: number
    vfPermanentModels?: number
    vfPreloadedSprites?: number
    cleanMixCount?: number
  }
  trackB: {
    vfLoadTime?: number
    utLoadTime?: number
    fmlLoadTime?: number
    mcLoadTime: number
    reducerWallSec?: number
    stwSec?: number
    pauseCount?: number
    maxPauseMs?: number
    peakBeforeMb?: number
    committedMaxMb?: number
    kernelCpuSec?: number
    pageFaults?: number
    rssMb?: number
    peakRssMb?: number
    privateMb?: number
    readMb?: number
    writeMb?: number
    phases: Record<string, number>
    modSteps: Record<string, number>
    cleanMixMaxSec?: number
    cleanroomTimings?: Record<string, number>
    cleanroomDiscoveryMs?: number
    fermiumScanMs?: number
    vfItemBakeSec?: number
    resourceReloads: number
    resourceReloadSec: number
    ctRecipeActionsSec: number
  }
  proc?: ProcSnapshot
  live?: LiveJvmInfo
  jfrFile?: string
}

/* ------------------------------------------------------------------- utils */

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

function sanitizeLabel(label: string): string {
  return label.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'run'
}

function timestampSlug(): string {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
}

function parsePositiveInt(raw: string | undefined, flag: string): number {
  if (!raw || !/^\d+$/.test(raw)) throw new Error(`Invalid value for ${flag}: "${raw ?? ''}" (expected integer >= 1)`)
  const n = Number.parseInt(raw, 10)
  if (!Number.isInteger(n) || n < 1) throw new Error(`Invalid value for ${flag}: "${raw}" (expected integer >= 1)`)
  return n
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2
}

function iqr(vals: number[]): number {
  if (vals.length < 4) return vals.length >= 2 ? Math.max(...vals) - Math.min(...vals) : 0
  const s = [...vals].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  const low = s.slice(0, mid)
  const high = s.length % 2 === 0 ? s.slice(mid) : s.slice(mid + 1)
  return median(high) - median(low)
}

function cpuTotals(): { active: number, idle: number } {
  let active = 0
  let idle = 0
  for (const c of os.cpus()) {
    active += c.times.user + c.times.nice + c.times.sys + c.times.irq
    idle += c.times.idle
  }
  return { active, idle }
}

function resolveJdkBin(exe: string): string {
  try {
    const cfg = JSON.parse(readFileSync(RELAUNCHER_CFG, 'utf8')) as { javaPath?: string }
    if (cfg.javaPath) {
      const candidate = join(dirname(cfg.javaPath), process.platform === 'win32' ? `${exe}.exe` : exe)
      if (existsSync(candidate)) return candidate
    }
  }
  catch { /* fall through */ }
  if (process.env.JAVA_HOME) {
    const candidate = join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? `${exe}.exe` : exe)
    if (existsSync(candidate)) return candidate
  }
  return process.platform === 'win32' ? `${exe}.exe` : exe
}

function parseMbValue(raw: string): number | undefined {
  const m = raw.match(/(\d+(?:\.\d+)?)\s*([KMG])B?/i)
  if (!m) return undefined
  const v = Number.parseFloat(m[1])
  const u = m[2].toUpperCase()
  if (u === 'G') return round(v * 1024, 1)
  if (u === 'K') return round(v / 1024, 1)
  return round(v, 1)
}

function execaSyncSafe(cmd: string, args: string[]): string | undefined {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : undefined
}

/* ----------------------------------------------------------------- parsers */

const FINISH_RGX = /(\[FML\]: Bar Finished: Loading took|\[VintageFix\]: Game launch took|\[Universal Tweaks\]: The game loaded in approximately) (\d+(?:\.\d+)?)(s| seconds)/g

const REPEATABLE_BARS = new Set([
  'Texture loading',
  'Texture stitching - Stitching master atlas',
  'Texture creation',
  'Texture mipmap and upload',
  'CCL ModelLoading: Blocks',
  'CCL ModelLoading: Items',
  'Loading sounds',
])

function sliceStartup(raw: string): string {
  const norm = raw.replace(/\r\n?/g, '\n')
  const srv = norm.indexOf('FMLServerAboutToStartEvent')
  const head = srv !== -1 ? norm.slice(0, srv) : norm
  let endIdx = head.length
  for (const m of head.matchAll(FINISH_RGX)) {
    const val = Number.parseFloat(m[2])
    if (m[1].startsWith('[FML]') && val < 5) continue
    const nl = head.indexOf('\n', (m.index ?? 0) + m[0].length)
    endIdx = nl === -1 ? head.length : nl + 1
  }
  return head.slice(0, endIdx)
}

function parseTodSec(line: string): number | undefined {
  const m = line.match(/^\[(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?\]/)
  if (!m) return undefined
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4] ?? 0) / 1000
}

function parseDebugMetrics(raw: string) {
  const text = sliceStartup(raw)
  let vfLoadTime: number | undefined
  let utLoadTime: number | undefined
  let fmlLoadTime: number | undefined
  let finishLineTodSec: number | undefined
  for (const m of text.matchAll(FINISH_RGX)) {
    const val = Number.parseFloat(m[2])
    if (!Number.isFinite(val)) continue
    if (m[1].startsWith('[VintageFix]')) vfLoadTime = Math.max(vfLoadTime ?? 0, val)
    else if (m[1].startsWith('[Universal Tweaks]')) utLoadTime = Math.max(utLoadTime ?? 0, val)
    else if (m[1].startsWith('[FML]') && val >= 5) fmlLoadTime = Math.max(fmlLoadTime ?? 0, val)
    else continue
    const lineStart = text.lastIndexOf('\n', m.index ?? 0) + 1
    const tod = parseTodSec(text.slice(lineStart, lineStart + 20))
    if (tod !== undefined) finishLineTodSec = tod
  }
  const mcLoadTime = Math.max(0, vfLoadTime ?? 0, utLoadTime ?? 0, fmlLoadTime ?? 0)
  const firstTodSec = text.split('\n', 50).map(parseTodSec).find(v => v !== undefined)
  let bootSpanSec: number | undefined
  if (firstTodSec !== undefined && finishLineTodSec !== undefined) {
    let diff = finishLineTodSec - firstTodSec
    if (diff < -43200) diff += 86400
    if (diff >= 0 && diff < 3600) bootSpanSec = diff
  }

  const phases: Record<string, number> = {}
  const barNames = [
    'Construction',
    'PreInitialization',
    'Rendering Setup',
    'Setting up dynamic models',
    'Initialization',
    'InterModComms$IMC',
    'PostInitialization',
    'LoadComplete',
    'ModIdMapping',
    ...REPEATABLE_BARS,
  ]
  for (const name of barNames) {
    const escaped = name.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&')
    const rgx = new RegExp(`\\[FML\\]: Bar Finished: ${escaped} took (\\d+\\.\\d+)s`, 'g')
    let agg = 0
    for (const m of text.matchAll(rgx)) {
      const v = Number.parseFloat(m[1])
      agg = REPEATABLE_BARS.has(name) ? agg + v : Math.max(agg, v)
    }
    if (agg > 0) phases[name] = round(agg, 3)
  }

  let resourceReloads = 0
  let resourceReloadSec = 0
  for (const m of text.matchAll(/\[FML\]: Bar Finished: Reloading took (\d+\.\d+)s/g)) {
    resourceReloads++
    resourceReloadSec += Number.parseFloat(m[1])
  }
  let ctRecipeActionsSec = 0
  for (const m of text.matchAll(/\[FML\]: Bar Finished: Applying (?:remove|add|brewing|late)[^\n]*? took (\d+\.\d+)s/g)) {
    ctRecipeActionsSec += Number.parseFloat(m[1])
  }

  const modSteps: Record<string, number> = {}
  const stepRgx = /\[Client thread\/DEBUG\] \[FML\]: Bar Step: (?:Construction|Loading Resources|PreInitialization|Initialization|InterModComms\$IMC|PostInitialization|LoadComplete|ModIdMapping) - (?:FML(?:File|Folder)ResourcePack:)?(.+?) took (\d+\.\d+)s/g
  const skipMods = new Set(['Minecraft Forge', 'Forge Mod Loader', 'Default', 'Reloading listeners', 'resources', 'CustomResources', 'CustomOverridingResources'])
  for (const m of text.matchAll(stepRgx)) {
    const name = m[1]
    if (skipMods.has(name) || /\.zip$/i.test(name)) continue
    modSteps[name] = round((modSteps[name] ?? 0) + Number.parseFloat(m[2]), 3)
  }
  for (const [k, v] of Object.entries(modSteps)) {
    if (v < 0.01) delete modSteps[k]
  }

  const atlas = text.match(/Created: (\d+)x(\d+) textures-atlas/)
  const atlasWidth = atlas ? Number.parseInt(atlas[1], 10) : undefined
  const atlasHeight = atlas ? Number.parseInt(atlas[2], 10) : undefined
  const atlasVramMb = atlasWidth && atlasHeight ? round((atlasWidth * atlasHeight * 4) / 1048576, 1) : undefined

  const tcon = text.match(/\[tconstruct-TextureGen\]: Generated (\d+) Textures for Materials/)
  const perm = text.match(/\[VintageFix\]: Permanently loaded (\d+) models/)
  const sprites = text.match(/\[VintageFix\]: Preloaded (\d+) sprites/)
  const bake = text.match(/\[VintageFix\]: Item baking finished in (\d+(?:\.\d+)?) s/)
  const disc = text.match(/\[Cleanroom\]: Finished discovering mods\. Found \d+ discovered mod ids in (\d+(?:\.\d+)?) ms/)
  const ferm = text.match(/\[FermiumJarScanner\]: Finished jar scanning, took (\d+(?:\.\d+)?) ms/)

  let cleanMixCount = 0
  let cleanMixMaxSec = 0
  for (const m of text.matchAll(/\[CleanMix\]: Prepared (\d+) mixins in (\d+[.,]\d+) sec/g)) {
    cleanMixCount += Number.parseInt(m[1], 10)
    const sec = Number.parseFloat(m[2].replace(',', '.'))
    if (Number.isFinite(sec) && sec > cleanMixMaxSec) cleanMixMaxSec = sec
  }

  const flareActive = /\[Flare\]:.*(?:Profiling|Started|Uploaded)/i.test(text)
  const probeZsSec = modSteps.ProbeZS

  return {
    vfLoadTime,
    utLoadTime,
    fmlLoadTime,
    mcLoadTime,
    bootSpanSec,
    finishLineTodSec,
    phases,
    modSteps,
    atlasWidth,
    atlasHeight,
    atlasVramMb,
    tconTexturesCount: tcon ? Number.parseInt(tcon[1], 10) : undefined,
    vfPermanentModels: perm ? Number.parseInt(perm[1], 10) : undefined,
    vfPreloadedSprites: sprites ? Number.parseInt(sprites[1], 10) : undefined,
    vfItemBakeSec: bake ? Number.parseFloat(bake[1]) : undefined,
    cleanroomDiscoveryMs: disc ? Number.parseFloat(disc[1]) : undefined,
    fermiumScanMs: ferm ? Number.parseFloat(ferm[1]) : undefined,
    cleanMixCount: cleanMixCount || undefined,
    cleanMixMaxSec: cleanMixMaxSec ? round(cleanMixMaxSec, 3) : undefined,
    resourceReloads,
    resourceReloadSec: round(resourceReloadSec, 3),
    ctRecipeActionsSec: round(ctRecipeActionsSec, 3),
    flareActive,
    probeZsSec,
  }
}

function parseFirstGcIsoMs(gcPath: string): number | undefined {
  try {
    const head = readFileSync(gcPath, 'utf8').slice(0, 4096)
    const m = head.match(/\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\](?:\[(\d+(?:\.\d+)?)s\])?/)
    if (!m) return undefined
    const iso = m[1].replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
    const ms = Date.parse(iso)
    if (!Number.isFinite(ms)) return undefined
    const upMs = m[2] ? Math.round(Number.parseFloat(m[2]) * 1000) : 0
    return ms - upMs
  }
  catch {
    return undefined
  }
}

function isGcLogFresh(debugPath: string, gcPath: string, maxSpanSec: number, bootStartMs?: number): boolean {
  try {
    const dbgMtime = statSync(debugPath).mtimeMs
    const gcMtime = statSync(gcPath).mtimeMs
    if (gcMtime <= 0) return false
    const gcStartMs = parseFirstGcIsoMs(gcPath)
    if (bootStartMs !== undefined && gcStartMs !== undefined) {
      return gcStartMs >= bootStartMs - 15_000 && gcStartMs <= Date.now() + 5_000
    }
    if (gcStartMs !== undefined) {
      const earliest = dbgMtime - (maxSpanSec + 180) * 1000
      return gcStartMs >= earliest && gcStartMs <= dbgMtime + 60_000
    }
    if (dbgMtime - gcMtime > (maxSpanSec + 180) * 1000) return false
    if (gcMtime - dbgMtime > 24 * 3_600_000) return false
    return true
  }
  catch {
    return false
  }
}

function parseGcWorkload(gcText: string, maxUptimeSec?: number): GcSummary | undefined {
  let collector = 'Unknown'
  let xmxMb: number | undefined
  let compactHeaders: boolean | undefined
  let pauseCount = 0
  let totalPauseMs = 0
  let maxPauseMs = 0
  let humongousCount = 0
  let evacuationFailures = 0
  let heapSamples = 0
  let reclaimedMb = 0
  let peakBeforeMb = 0
  let peakLiveMb = 0
  let endLiveMb = 0
  let committedMaxMb = 0

  const pauseRe = /\[(\d+(?:\.\d+)?)s\].*GC\(\d+\)\s+Pause\s+.*?(?:\s+(\d+)M->(\d+)M\((\d+)M\))?\s+(\d+(?:\.\d+)?)ms\s*$/

  for (const line of gcText.split(/\r?\n/)) {
    if (collector === 'Unknown') {
      if (line.includes('Using G1')) collector = 'G1GC'
      else if (line.includes('Using ZGC')) collector = 'ZGC'
      else if (line.includes('Using Shenandoah')) collector = 'Shenandoah'
      else if (line.includes('Using Parallel')) collector = 'ParallelGC'
      else if (line.includes('Using Serial')) collector = 'SerialGC'
    }
    if (xmxMb === undefined) {
      const cap = line.match(/Heap Max Capacity:\s*(\d+(?:\.\d+)?)([KMG])/i)
      if (cap) xmxMb = parseMbValue(`${cap[1]}${cap[2]}`)
    }
    if (compactHeaders === undefined && line.includes('UseCompactObjectHeaders')) {
      compactHeaders = /UseCompactObjectHeaders\s+1/.test(line)
    }
    if (/\[gc,/.test(line)) continue
    const m = line.match(pauseRe)
    if (!m) continue
    const uptime = Number.parseFloat(m[1])
    if (maxUptimeSec !== undefined && uptime > maxUptimeSec) continue
    const pauseMs = Number.parseFloat(m[5])
    pauseCount++
    totalPauseMs += pauseMs
    if (pauseMs > maxPauseMs) maxPauseMs = pauseMs
    if (line.includes('Humongous Allocation')) humongousCount++
    if (line.includes('Evacuation Failure')) evacuationFailures++
    if (m[2] && m[3] && m[4]) {
      heapSamples++
      const before = Number.parseInt(m[2], 10)
      const after = Number.parseInt(m[3], 10)
      const committed = Number.parseInt(m[4], 10)
      reclaimedMb += Math.max(0, before - after)
      if (before > peakBeforeMb) peakBeforeMb = before
      if (after > peakLiveMb) peakLiveMb = after
      endLiveMb = after
      if (committed > committedMaxMb) committedMaxMb = committed
    }
  }

  if (pauseCount === 0) return undefined
  return {
    collector,
    xmxMb,
    compactHeaders,
    pauseCount,
    totalPauseSec: round(totalPauseMs / 1000, 3),
    maxPauseMs: round(maxPauseMs, 1),
    meanPauseMs: round(totalPauseMs / pauseCount, 1),
    humongousCount,
    evacuationFailures,
    ...heapSamples > 0
      ? {
          reclaimedMb,
          allocatedApproxMb: reclaimedMb + endLiveMb,
          peakBeforeMb,
          peakLiveMb,
          endLiveMb,
          committedMaxMb,
        }
      : {},
  }
}

function parseCleanroomDat(buf: Buffer): Record<string, number> | undefined {
  if (buf.length < 8) return undefined
  let o = 0
  const ver = buf.readInt32BE(o)
  o += 4
  if (ver < 1 || ver > 10) return undefined
  const count = buf.readInt32BE(o)
  o += 4
  if (count < 0 || count > 1000) return undefined
  const out: Record<string, number> = {}
  for (let i = 0; i < count; i++) {
    if (o + 2 > buf.length) return undefined
    const len = buf.readUInt16BE(o)
    o += 2
    if (o + len + 4 > buf.length) return undefined
    const key = buf.toString('utf8', o, o + len)
    o += len
    out[key] = buf.readInt32BE(o)
    o += 4
  }
  return out
}

function normalizeJvmArgs(raw: string): string {
  return raw
    .replace(/-Xlog:gc\S+/g, '')
    .replace(/-Dlog4j\.configurationFile=\S+/g, '')
    .replace(/-XX:StartFlightRecording=\S+/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ')
}

function modRosterParity(): { modCount: number, modRosterHash: string } {
  const modsDir = 'mods'
  if (!existsSync(modsDir)) return { modCount: 0, modRosterHash: '' }
  const jars = readdirSync(modsDir).filter(f => f.endsWith('.jar')).sort()
  const hash = createHash('sha256').update(jars.join('\n')).digest('hex').slice(0, 12)
  return { modCount: jars.length, modRosterHash: hash }
}

function readGitParity(): { gitHead: string, gitDirty: boolean } {
  let gitHead = 'unknown'
  let gitDirty = false
  try {
    const r = execaSyncSafe('git', ['rev-parse', '--short', 'HEAD'])
    if (r) gitHead = r
    const s = execaSyncSafe('git', ['status', '--short'])
    gitDirty = Boolean(s && s.trim().length > 0)
  }
  catch { /* ignore */ }
  return { gitHead, gitDirty }
}

function readParity(timing: SnapshotTiming, dbg: ReturnType<typeof parseDebugMetrics>, gc?: GcSummary, hasFreshGcLog = false, injectedJfr = false): ParityInfo {
  const { gitHead, gitDirty } = readGitParity()
  const { modCount, modRosterHash } = modRosterParity()
  let jvmArgs = ''
  try {
    const cfg = JSON.parse(readFileSync(RELAUNCHER_CFG, 'utf8')) as { args?: string }
    jvmArgs = typeof cfg.args === 'string' ? cfg.args.trim() : ''
  }
  catch { /* missing */ }
  let probeZsActive = false
  try {
    const cfgOn = /B:dumpDZS=true/i.test(readFileSync(PROBEZS_CFG, 'utf8'))
    const hasJar = existsSync('mods') && readdirSync('mods').some(f => f.endsWith('.jar') && /probezs/i.test(f))
    probeZsActive = dbg.probeZsSec !== undefined || (cfgOn && hasJar)
  }
  catch { /* missing */ }
  let flareStagesActive = false
  try {
    const fc = readFileSync(FLARE_CFG, 'utf8')
    const m = fc.match(/S:stages <([^>]*)>/)
    flareStagesActive = Boolean(m && m[1].trim().length > 0)
  }
  catch { /* missing */ }
  return {
    gitHead,
    gitDirty,
    modCount,
    modRosterHash,
    jvmArgs,
    jvmArgsNormalized: normalizeJvmArgs(jvmArgs),
    xmxMb: gc?.xmxMb,
    flareActive: dbg.flareActive || flareStagesActive,
    jfrActive: injectedJfr || /StartFlightRecording/.test(jvmArgs),
    probeZsActive,
    probeZsSec: dbg.probeZsSec,
    hasGcLog: hasFreshGcLog,
    hasDebugMs: existsSync(DEBUG_MS_LOG) && statSync(DEBUG_MS_LOG).size > 0,
    snapshotTiming: timing,
  }
}

/* ----------------------------------------------------------- live sampling */

/** One single CIM call targeting RelaunchMainWrapper (never polls during boot). */
async function queryGameProcessOnce(): Promise<ProcSnapshot | undefined> {
  if (process.platform !== 'win32') return undefined
  const cwdNorm = resolve('.').replace(/\\/g, '/').toLowerCase()
  const script = `Get-CimInstance Win32_Process -Filter "Name='javaw.exe' OR Name='java.exe'" | Select-Object ProcessId,CommandLine,WorkingSetSize,PeakWorkingSetSize,PrivatePageCount,PageFaults,KernelModeTime,UserModeTime,ReadTransferCount,WriteTransferCount | ConvertTo-Json -Compress`
  try {
    const { stdout } = await execa('powershell', ['-NoProfile', '-Command', script], { timeout: 15_000 })
    const trimmed = stdout.trim()
    if (!trimmed) return undefined
    const parsed = JSON.parse(trimmed)
    const rows = (Array.isArray(parsed) ? parsed : [parsed]) as Array<Record<string, unknown>>
    const wrappers = rows.filter((r) => {
      const cmd = String(r.CommandLine ?? '').replace(/\\/g, '/').toLowerCase()
      return cmd.includes('relaunchmainwrapper')
        && !cmd.includes('crash_assistant')
        && !cmd.includes('mctools.reducer.server')
    })
    const target = wrappers.find(r => String(r.CommandLine ?? '').replace(/\\/g, '/').toLowerCase().includes(cwdNorm))
      ?? (wrappers.length === 1 ? wrappers[0] : undefined)
    if (!target || target.ProcessId === undefined) return undefined
    const num = (v: unknown) => {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN
      return Number.isFinite(n) ? n : 0
    }
    const userCpuSec = round(num(target.UserModeTime) / 1e7, 2)
    const kernelCpuSec = round(num(target.KernelModeTime) / 1e7, 2)
    const peakWs = num(target.PeakWorkingSetSize)
    return {
      pid: Math.round(num(target.ProcessId)),
      userCpuSec,
      kernelCpuSec,
      totalCpuSec: round(userCpuSec + kernelCpuSec, 2),
      rssMb: Math.round(num(target.WorkingSetSize) / 1048576),
      // Win32_Process.PeakWorkingSetSize is KiB on Windows CIM (bytes only if unusually huge).
      peakRssMb: peakWs > 0 ? Math.round(peakWs > 1e8 ? peakWs / 1048576 : peakWs / 1024) : undefined,
      privateMb: Math.round(num(target.PrivatePageCount) / 1048576),
      pageFaults: Math.round(num(target.PageFaults)),
      readMb: round(num(target.ReadTransferCount) / 1048576, 1),
      writeMb: round(num(target.WriteTransferCount) / 1048576, 1),
    }
  }
  catch {
    return undefined
  }
}

async function queryMcPerf(): Promise<LiveJvmInfo['perf']> {
  try {
    const { stdout } = await execa('pnpm', ['mc', 'perf', '--json'], { timeout: 10_000 })
    const parsed = JSON.parse(stdout) as { ok?: boolean, perf?: Record<string, unknown> }
    return parsed.ok && parsed.perf ? parsed.perf : undefined
  }
  catch {
    return undefined
  }
}

function extractPerfNum(perf: Record<string, unknown> | undefined): LiveJvmInfo['perfNum'] | undefined {
  if (!perf) return undefined
  const out: NonNullable<LiveJvmInfo['perfNum']> = {}
  const firstMb = (k: string) => {
    const raw = perf[k]
    if (typeof raw !== 'string') return undefined
    const [leftRaw, rightRaw] = raw.split('/')
    const left = leftRaw.trim()
    if (/[KMG]B?$/i.test(left)) return parseMbValue(left)
    // Only inherit denominator unit when both sides share unambiguous M/K units (avoid e.g. "980/1.5G").
    if (rightRaw && /^\d+$/.test(left)) {
      const rm = rightRaw.trim().match(/^(\d+(?:\.\d+)?)\s*([KM])B?/i)
      if (rm) return parseMbValue(`${left}${rm[2]}`)
    }
    return undefined
  }
  out.heapUsedMb = firstMb('heap')
  out.metaUsedMb = firstMb('meta')
  out.ccsUsedMb = firstMb('ccs')
  out.bufMb = typeof perf.buf === 'string' ? parseMbValue(perf.buf) : undefined
  if (typeof perf.cls === 'number') out.loadedClasses = perf.cls
  else if (typeof perf.cls === 'string') {
    const m = perf.cls.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k)?/i)
    if (m) out.loadedClasses = Math.round(Number.parseFloat(m[1]) * (m[2] ? 1000 : 1))
  }
  if (typeof perf.jit === 'string') {
    const m = perf.jit.match(/(\d+(?:\.\d+)?)\s*ms/i)
    if (m) out.jitMs = Number.parseFloat(m[1])
  }
  return Object.values(out).some(v => v !== undefined) ? out : undefined
}

async function runGcLive(pid: number): Promise<Pick<LiveJvmInfo, 'gcLiveHeapMb' | 'gcLiveRaw' | 'metaspaceUsedMb'>> {
  const jcmd = resolveJdkBin('jcmd')
  const out: Pick<LiveJvmInfo, 'gcLiveHeapMb' | 'gcLiveRaw' | 'metaspaceUsedMb'> = {}
  try {
    await execa(jcmd, [String(pid), 'GC.run'], { timeout: 30_000 })
    const { stdout: heap } = await execa(jcmd, [String(pid), 'GC.heap_info'], { timeout: 15_000 })
    out.gcLiveRaw = heap.trim().split(/\r?\n/).slice(0, 6).join(' | ')
    const psMatches = [...heap.matchAll(/(?:PSYoungGen|ParOldGen|DefNew|Tenured|def new generation|tenured generation)\s+total\s+\d+[KMG],\s*used\s+(\d+(?:\.\d+)?[KMG])/gi)]
    if (psMatches.length > 0) {
      out.gcLiveHeapMb = round(psMatches.reduce((acc, m) => acc + (parseMbValue(m[1]) ?? 0), 0), 1)
    }
    else {
      const used = heap.match(/(?:garbage-first heap|ShenandoahHeap)\s+total\s+(?:reserved\s+\d+[KMG],\s*committed\s+\d+[KMG]|[\d.]+[KMG]),\s*used\s+(\d+(?:\.\d+)?[KMG])/i)
        ?? heap.match(/ZHeap\s+used\s+(\d+(?:\.\d+)?[KMG])/i)
        ?? heap.match(/total\s+(?:reserved\s+\d+[KMG],\s*committed\s+\d+[KMG]|[\d.]+[KMG]),\s*used\s+(\d+(?:\.\d+)?[KMG])/i)
      if (used) out.gcLiveHeapMb = parseMbValue(used[1])
    }
    const { stdout: meta } = await execa(jcmd, [String(pid), 'VM.metaspace'], { timeout: 15_000 })
    const mu = meta.match(/Metaspace\s+used\s+(\d+(?:\.\d+)?\s*[KMG]B?)/i)
      ?? meta.match(/Both:.*?(\d+(?:\.\d+)?\s*[KMG]B?)\s*(?:\([^)]*\)\s*)?used/i)
      ?? heap.match(/Metaspace\s+used\s+(\d+(?:\.\d+)?\s*[KMG]B?)/i)
    if (mu) out.metaspaceUsedMb = parseMbValue(mu[1])
  }
  catch (e) {
    process.stderr.write(chalk.yellow(`Warning: --gc-live failed: ${e instanceof Error ? e.message : String(e)}\n`))
  }
  return out
}

/* ------------------------------------------- host contention & swap guards */

const THRESHOLDS = {
  preflightWarnFreeRamMb: 4096,
  preflightTaintFreeRamMb: 2560,
  preflightWarnHeadroomMb: 1536,
  preflightTaintHeadroomMb: 512,
  preflightWarnCommitPct: 72,
  preflightTaintCommitPct: 85,
  preflightWarnProjectedCommitPct: 90,
  preflightTaintProjectedCommitPct: 98,
  preflightWarnPageFilePct: 35,
  preflightTaintPageFilePct: 60,
  preflightWarnPagesOut: 20,
  preflightTaintPagesOut: 100,
  preflightWarnCpuPct: 30,
  preflightTaintCpuPct: 50,
  midWarnFreeRamMb: 1536,
  midTaintFreeRamMb: 1024,
  midTaintUnexplainedRamDropMb: 1536,
  midTaintHardRamDropMb: 2560,
  midWarnCommitPct: 85,
  midTaintCommitPct: 92,
  midTaintCommitJumpPct: 8,
  midTaintFreeRamSwapGateMb: 4096,
  midWarnPagesOut: 100,
  midTaintPagesOutSustained: 200,
  midTaintPagesOutSpike: 1000,
  midWarnPageReadsSustained: 250,
  midTaintPageReadsSustained: 500,
  midWarnNonMcCpuPct: 20,
  midTaintNonMcCpuPct: 30,
  midTaintSingleProcCpuPct: 20,
  midTaintProcRamGrowMb: 512,
  midTaintMemCompGrowMb: 384,
  estimatedMcOverheadMb: 1800,
}

const VERDICT_RANK: Record<Verdict, number> = {
  UNMEASURED: 0,
  CLEAN: 1,
  NOISY: 2,
  TAINTED: 3,
  CONTAMINATED: 3,
}

function isTaintedVerdict(v?: Verdict): boolean {
  return v === 'TAINTED' || v === 'CONTAMINATED'
}

function isSnapshotTainted(s: BenchmarkSnapshot): boolean {
  return Boolean(s.contention.tainted || isTaintedVerdict(s.contention.verdict))
}

function parseXmxMb(args: string): number | undefined {
  const m = args.match(/-Xmx(\d+(?:\.\d+)?)([kmg])/i)
  if (!m) return undefined
  const v = Number.parseFloat(m[1])
  const u = m[2].toUpperCase()
  if (u === 'G') return Math.round(v * 1024)
  if (u === 'K') return Math.round(v / 1024)
  return Math.round(v)
}

function readConfiguredXmxMb(): number | undefined {
  try {
    const cfg = JSON.parse(readFileSync(RELAUNCHER_CFG, 'utf8')) as { args?: string }
    if (typeof cfg.args === 'string') return parseXmxMb(cfg.args)
  }
  catch { /* missing */ }
  return undefined
}

function encodePsScript(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

function formatProc(p?: ProcessSample): string {
  if (!p) return ''
  const parts = [`${p.name} (pid=${p.pid})`]
  if (p.cpuPct !== undefined) parts.push(`cpu=${round(p.cpuPct, 1)}%`)
  else if (p.cpuSecDelta !== undefined) parts.push(`dCpu=${round(p.cpuSecDelta, 1)}s`)
  if (p.deltaWsMb !== undefined && Math.abs(p.deltaWsMb) >= 64) parts.push(`dWS=${p.deltaWsMb > 0 ? '+' : ''}${p.deltaWsMb}MB`)
  if (p.deltaPmMb !== undefined && Math.abs(p.deltaPmMb) >= 64) parts.push(`dPM=${p.deltaPmMb > 0 ? '+' : ''}${p.deltaPmMb}MB`)
  parts.push(`WS=${p.wsMb}MB`, `PM=${p.pmMb}MB`)
  return parts.join(' ')
}

function formatTrigger(t: TaintTrigger): string {
  const proc = t.topProcess ? ` | top=${formatProc(t.topProcess)}` : ''
  const detail = t.detail ? ` (${t.detail})` : ''
  return `[${t.severity} ${t.phase} +${round(t.elapsedSec, 1)}s @ ${t.timestamp}] ${t.trigger}: ${t.metric}=${t.value} (threshold ${t.threshold})${detail}${proc}`
}

async function sampleNodeCpuPct(durationMs = 1000): Promise<number> {
  const a = cpuTotals()
  await new Promise(r => setTimeout(r, durationMs))
  const b = cpuTotals()
  const dAct = Math.max(0, b.active - a.active)
  const dTot = dAct + Math.max(0, b.idle - a.idle)
  return dTot > 0 ? round((dAct / dTot) * 100, 1) : 0
}

async function runPreflightCheck(): Promise<PreflightSnapshot> {
  const totalRamMb = Math.round(os.totalmem() / 1048576)
  const freeRamMbNode = Math.round(os.freemem() / 1048576)
  const targetXmxMb = readConfiguredXmxMb()
  const estimatedMcMb = targetXmxMb !== undefined ? targetXmxMb + THRESHOLDS.estimatedMcOverheadMb : undefined
  const hostCores = os.cpus().length
  const cpuPromise = sampleNodeCpuPct(1000)

  let winData: {
    availMb?: number
    commitUsedMb?: number
    commitLimMb?: number
    commitPct?: number
    pfAllocMb?: number
    pfUsedMb?: number
    pagesOut?: number
    pagesIn?: number
    pageReads?: number
    topCpu?: ProcessSample[]
    topRam?: ProcessSample[]
  } | undefined

  if (process.platform === 'win32') {
    const script = `$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$pf = Get-CimInstance Win32_PageFileUsage
$pfAlloc = [int](($pf | Measure-Object AllocatedBaseSize -Sum).Sum)
$pfUsed = [int](($pf | Measure-Object CurrentUsage -Sum).Sum)
$pagesOut = $null; $pagesIn = $null; $pageReads = $null
try {
  $pcOut = New-Object Diagnostics.PerformanceCounter('Memory','Pages Output/sec')
  $pcIn = New-Object Diagnostics.PerformanceCounter('Memory','Pages Input/sec')
  $pcRd = New-Object Diagnostics.PerformanceCounter('Memory','Page Reads/sec')
  $null = $pcOut.NextValue(); $null = $pcIn.NextValue(); $null = $pcRd.NextValue()
  $prevCpu = @{}
  foreach ($p in (Get-Process)) { try { $prevCpu[$p.Id] = [double]$p.TotalProcessorTime.TotalSeconds } catch {} }
  Start-Sleep -Milliseconds 1000
  $pagesOut = [math]::Round($pcOut.NextValue(), 1)
  $pagesIn = [math]::Round($pcIn.NextValue(), 1)
  $pageReads = [math]::Round($pcRd.NextValue(), 1)
  $procs = Get-Process
  $cpuList = @()
  foreach ($p in $procs) {
    if ($p.Id -eq $PID -or $p.ProcessName -in @('Idle','System','Registry')) { continue }
    try {
      $c = [double]$p.TotalProcessorTime.TotalSeconds
      $dc = if ($prevCpu.ContainsKey($p.Id)) { $c - $prevCpu[$p.Id] } else { 0 }
      if ($dc -gt 0.05) {
        $cpuList += [ordered]@{ name=$p.ProcessName; pid=$p.Id; cpuSecDelta=[math]::Round($dc,2); cpuPct=[math]::Round(($dc / ${Math.max(1, hostCores)}) * 100,1); wsMb=[math]::Round($p.WorkingSet64/1MB); pmMb=[math]::Round($p.PrivateMemorySize64/1MB) }
      }
    } catch {}
  }
  $topCpu = @($cpuList | Sort-Object { $_.cpuSecDelta } -Descending | Select-Object -First 5)
  $topRam = @($procs | Where-Object { $_.Id -ne $PID -and $_.ProcessName -notin @('Idle','System') } | Sort-Object PrivateMemorySize64 -Descending | Select-Object -First 5 | ForEach-Object { [ordered]@{ name=$_.ProcessName; pid=$_.Id; wsMb=[math]::Round($_.WorkingSet64/1MB); pmMb=[math]::Round($_.PrivateMemorySize64/1MB) } })
} catch { $topCpu = @(); $topRam = @() }
$commitLimMb = if ($os) { [math]::Round($os.TotalVirtualMemorySize / 1024) } else { $null }
$commitUsedMb = if ($os) { [math]::Round(($os.TotalVirtualMemorySize - $os.FreeVirtualMemory) / 1024) } else { $null }
$commitPct = if ($commitLimMb -gt 0) { [math]::Round(($commitUsedMb / $commitLimMb) * 100, 1) } else { $null }
$availMb = if ($os) { [math]::Round($os.FreePhysicalMemory / 1024) } else { $null }
[ordered]@{ availMb=$availMb; commitUsedMb=$commitUsedMb; commitLimMb=$commitLimMb; commitPct=$commitPct; pfAllocMb=$pfAlloc; pfUsedMb=$pfUsed; pagesOut=$pagesOut; pagesIn=$pagesIn; pageReads=$pageReads; topCpu=$topCpu; topRam=$topRam } | ConvertTo-Json -Compress -Depth 4`
    try {
      const { stdout } = await execa('powershell', ['-NoProfile', '-EncodedCommand', encodePsScript(script)], { timeout: 15_000 })
      const trimmed = stdout.trim()
      if (trimmed) winData = JSON.parse(trimmed)
    }
    catch (e) {
      process.stderr.write(chalk.yellow(`Warning: Windows pre-flight query failed: ${e instanceof Error ? e.message : String(e)}\n`))
    }
  }

  const cpuLoadPct = await cpuPromise
  const freeRamMb = winData?.availMb ?? freeRamMbNode
  const freeRamPct = totalRamMb > 0 ? round((freeRamMb / totalRamMb) * 100, 1) : 0
  const commitUsedMb = winData?.commitUsedMb
  const commitLimitMb = winData?.commitLimMb
  const commitUsedPct = winData?.commitPct
  const pageFileAllocatedMb = winData?.pfAllocMb
  const pageFileUsedMb = winData?.pfUsedMb
  const pageFileUsedPct = pageFileAllocatedMb && pageFileAllocatedMb > 0 && pageFileUsedMb !== undefined
    ? round((pageFileUsedMb / pageFileAllocatedMb) * 100, 1)
    : undefined
  const pagesOutPerSec = winData?.pagesOut
  const pagesInPerSec = winData?.pagesIn
  const pageReadsPerSec = winData?.pageReads
  const topCpuProcesses = Array.isArray(winData?.topCpu) ? winData.topCpu : []
  const topRamProcesses = Array.isArray(winData?.topRam) ? winData.topRam : []
  const estimatedHeadroomMb = estimatedMcMb !== undefined ? freeRamMb - estimatedMcMb : undefined
  const timestamp = new Date().toISOString()
  const triggers: TaintTrigger[] = []
  const push = (severity: 'WARN' | 'TAINTED', trigger: string, metric: string, value: number | string, threshold: number | string, detail?: string, topProcess?: ProcessSample) => {
    triggers.push({ timestamp, elapsedSec: 0, phase: 'preflight', severity, trigger, metric, value, threshold, detail, topProcess })
  }

  const topRam = topRamProcesses[0]
  const topCpu = topCpuProcesses[0]

  if (freeRamMb < THRESHOLDS.preflightTaintFreeRamMb) {
    push('TAINTED', 'preflight-low-ram', 'freeRamMb', freeRamMb, `<${THRESHOLDS.preflightTaintFreeRamMb}`, 'severe swap/OOM risk', topRam)
  }
  else if (freeRamMb < THRESHOLDS.preflightWarnFreeRamMb) {
    push('WARN', 'preflight-low-ram', 'freeRamMb', freeRamMb, `<${THRESHOLDS.preflightWarnFreeRamMb}`, 'limited RAM headroom', topRam)
  }

  if (estimatedHeadroomMb !== undefined) {
    if (estimatedHeadroomMb < THRESHOLDS.preflightTaintHeadroomMb) {
      push('TAINTED', 'preflight-headroom', 'estimatedHeadroomMb', estimatedHeadroomMb, `<${THRESHOLDS.preflightTaintHeadroomMb}`, `targetXmx=${targetXmxMb}MB estMc=${estimatedMcMb}MB`, topRam)
    }
    else if (estimatedHeadroomMb < THRESHOLDS.preflightWarnHeadroomMb) {
      push('WARN', 'preflight-headroom', 'estimatedHeadroomMb', estimatedHeadroomMb, `<${THRESHOLDS.preflightWarnHeadroomMb}`, `targetXmx=${targetXmxMb}MB estMc=${estimatedMcMb}MB`, topRam)
    }
  }

  if (commitUsedPct !== undefined) {
    if (commitUsedPct >= THRESHOLDS.preflightTaintCommitPct) {
      push('TAINTED', 'preflight-high-commit', 'commitUsedPct', `${commitUsedPct}%`, `>=${THRESHOLDS.preflightTaintCommitPct}%`, `${commitUsedMb}/${commitLimitMb}MB`, topRam)
    }
    else if (commitUsedPct >= THRESHOLDS.preflightWarnCommitPct) {
      push('WARN', 'preflight-high-commit', 'commitUsedPct', `${commitUsedPct}%`, `>=${THRESHOLDS.preflightWarnCommitPct}%`, `${commitUsedMb}/${commitLimitMb}MB`, topRam)
    }
  }

  if (commitUsedMb !== undefined && commitLimitMb && commitLimitMb > 0 && estimatedMcMb !== undefined) {
    const projectedPct = round(((commitUsedMb + estimatedMcMb) / commitLimitMb) * 100, 1)
    if (projectedPct >= THRESHOLDS.preflightTaintProjectedCommitPct) {
      push('TAINTED', 'preflight-projected-commit', 'projectedCommitPct', `${projectedPct}%`, `>=${THRESHOLDS.preflightTaintProjectedCommitPct}%`, `after +${estimatedMcMb}MB MC footprint`, topRam)
    }
    else if (projectedPct >= THRESHOLDS.preflightWarnProjectedCommitPct) {
      push('WARN', 'preflight-projected-commit', 'projectedCommitPct', `${projectedPct}%`, `>=${THRESHOLDS.preflightWarnProjectedCommitPct}%`, `after +${estimatedMcMb}MB MC footprint`, topRam)
    }
  }

  if (pageFileUsedPct !== undefined) {
    if (pageFileUsedPct >= THRESHOLDS.preflightTaintPageFilePct) {
      push('TAINTED', 'preflight-high-pagefile', 'pageFileUsedPct', `${pageFileUsedPct}%`, `>=${THRESHOLDS.preflightTaintPageFilePct}%`, `${pageFileUsedMb}/${pageFileAllocatedMb}MB`, topRam)
    }
    else if (pageFileUsedPct >= THRESHOLDS.preflightWarnPageFilePct) {
      push('WARN', 'preflight-high-pagefile', 'pageFileUsedPct', `${pageFileUsedPct}%`, `>=${THRESHOLDS.preflightWarnPageFilePct}%`, `${pageFileUsedMb}/${pageFileAllocatedMb}MB`, topRam)
    }
  }

  if (pagesOutPerSec !== undefined) {
    if (pagesOutPerSec >= THRESHOLDS.preflightTaintPagesOut) {
      push('TAINTED', 'preflight-swap-active', 'pagesOutPerSec', pagesOutPerSec, `>=${THRESHOLDS.preflightTaintPagesOut}`, 'Windows actively paging out before launch', topRam)
    }
    else if (pagesOutPerSec >= THRESHOLDS.preflightWarnPagesOut) {
      push('WARN', 'preflight-swap-active', 'pagesOutPerSec', pagesOutPerSec, `>=${THRESHOLDS.preflightWarnPagesOut}`, 'pagefile write activity detected', topRam)
    }
  }

  if (cpuLoadPct >= THRESHOLDS.preflightTaintCpuPct) {
    push('TAINTED', 'preflight-high-cpu', 'cpuLoadPct', `${cpuLoadPct}%`, `>=${THRESHOLDS.preflightTaintCpuPct}%`, 'heavy background CPU load', topCpu)
  }
  else if (cpuLoadPct >= THRESHOLDS.preflightWarnCpuPct) {
    push('WARN', 'preflight-high-cpu', 'cpuLoadPct', `${cpuLoadPct}%`, `>=${THRESHOLDS.preflightWarnCpuPct}%`, 'elevated background CPU load', topCpu)
  }

  const verdict: PreflightSnapshot['verdict'] = triggers.some(t => t.severity === 'TAINTED')
    ? 'TAINTED'
    : triggers.some(t => t.severity === 'WARN')
      ? 'WARN'
      : 'OK'

  return {
    timestamp,
    totalRamMb,
    freeRamMb,
    freeRamPct,
    commitUsedMb,
    commitLimitMb,
    commitUsedPct,
    pageFileAllocatedMb,
    pageFileUsedMb,
    pageFileUsedPct,
    pagesOutPerSec,
    pagesInPerSec,
    pageReadsPerSec,
    cpuLoadPct,
    targetXmxMb,
    estimatedMcMb,
    estimatedHeadroomMb,
    topCpuProcesses,
    topRamProcesses,
    verdict,
    triggers,
  }
}

function printPreflightSummary(pf: PreflightSnapshot): void {
  const vColor = pf.verdict === 'OK' ? chalk.green : pf.verdict === 'WARN' ? chalk.yellow : chalk.red.bold
  process.stdout.write(`${chalk.bold('Pre-flight Host Check:')} ${vColor(pf.verdict)}\n`)
  const ramLine = `  RAM: ${pf.freeRamMb}/${pf.totalRamMb}MB free (${pf.freeRamPct}%)`
    + (pf.targetXmxMb !== undefined ? ` | targetXmx=${pf.targetXmxMb}MB | estHeadroom=${pf.estimatedHeadroomMb}MB` : '')
  process.stdout.write(`${ramLine}\n`)
  if (pf.commitUsedPct !== undefined) {
    const pfStr = pf.pageFileAllocatedMb !== undefined ? ` | pagefile=${pf.pageFileUsedMb}/${pf.pageFileAllocatedMb}MB (${pf.pageFileUsedPct}%)` : ''
    process.stdout.write(`  Commit: ${pf.commitUsedMb}/${pf.commitLimitMb}MB (${pf.commitUsedPct}%)${pfStr}\n`)
  }
  const swapStr = pf.pagesOutPerSec !== undefined
    ? ` | swap out=${pf.pagesOutPerSec}/s in=${pf.pagesInPerSec}/s pageReads=${pf.pageReadsPerSec}/s`
    : ''
  process.stdout.write(`  CPU: ${pf.cpuLoadPct}%${swapStr}\n`)
  if (pf.topCpuProcesses.length) {
    process.stdout.write(`  Top CPU: ${pf.topCpuProcesses.slice(0, 3).map(formatProc).join(' ; ')}\n`)
  }
  if (pf.topRamProcesses.length) {
    process.stdout.write(`  Top RAM: ${pf.topRamProcesses.slice(0, 3).map(formatProc).join(' ; ')}\n`)
  }
  if (pf.triggers.length) {
    const out = pf.verdict === 'TAINTED' ? process.stderr : process.stdout
    for (const t of pf.triggers) {
      const c = t.severity === 'TAINTED' ? chalk.red : chalk.yellow
      out.write(`  ${c(formatTrigger(t))}\n`)
    }
  }
}

interface HostMemSample {
  kind: 'mem'
  ts: string
  availMb: number
  commitPct?: number
  commitUsedMb?: number
  commitLimMb?: number
  pagesOut?: number
  pagesIn?: number
  pageReads?: number
}

interface HostProcSample {
  kind: 'proc'
  ts: string
  dtSec: number
  mcPid?: number
  mcWsMb: number
  mcPmMb: number
  mcDeltaWsMb: number
  mcDeltaPmMb: number
  mcDeltaCpuSec: number
  nonMcCpuSec: number
  nonMcCpuPct: number
  memCompWsMb: number
  memCompDeltaWsMb: number
  topCpu: ProcessSample[]
  topRam: ProcessSample[]
  bigRamGrowers: ProcessSample[]
}

class HostMonitor {
  private readonly hostCores = os.cpus().length
  private readonly runStartMs: number
  private readonly jvmStartedFn: () => boolean
  private readonly selfPid = process.pid
  private readonly triggers: TaintTrigger[] = []
  private readonly reportedKeys = new Set<string>()
  private readonly freeRamHistory: Array<{ ms: number, mb: number }> = []
  private readonly competitorCpu = new Map<string, ProcessSample>()
  private readonly onTrigger?: (t: TaintTrigger) => void
  private nodeTimer?: NodeJS.Timeout
  private psChild?: ReturnType<typeof spawn>
  private psBuf = ''
  private lastCommitPct?: number
  private prevMemCommitPct?: number
  private prevMemAvailMb?: number
  private consecPagesOutHigh = 0
  private consecPageReadsWarn = 0
  private consecPageReadsHigh = 0
  private lastTopRamProc?: ProcessSample
  private snapFlagPath?: string
  private snapCooldownMs = 0

  minFreeRamMb = Math.round(os.freemem() / 1048576)
  maxCommitPct?: number
  peakPagesOutPerSec?: number
  peakPagesInPerSec?: number
  peakPageReadsPerSec?: number
  maxNonMcCpuPct?: number
  maxFreeRamDropMb = 0
  monitorOtherCpuSec = 0
  samples = 0
  monitorSamples = 0
  monitorMode: 'win32-perfcounter' | 'node-only' = process.platform === 'win32' ? 'win32-perfcounter' : 'node-only'

  constructor(runStartMs: number, jvmStartedFn: () => boolean, initialTriggers: TaintTrigger[] = [], onTrigger?: (t: TaintTrigger) => void) {
    this.runStartMs = runStartMs
    this.jvmStartedFn = jvmStartedFn
    this.onTrigger = onTrigger
    for (const t of initialTriggers) this.triggers.push(t)
  }

  private emitTrigger(
    severity: 'WARN' | 'TAINTED',
    trigger: string,
    metric: string,
    value: number | string,
    threshold: number | string,
    detail?: string,
    topProcess?: ProcessSample,
    dedupeKey?: string,
  ): void {
    const key = dedupeKey ?? `${severity}:${trigger}`
    if (this.reportedKeys.has(key)) return
    this.reportedKeys.add(key)
    const t: TaintTrigger = {
      timestamp: new Date().toISOString(),
      elapsedSec: round((Date.now() - this.runStartMs) / 1000, 1),
      phase: 'mid-run',
      severity,
      trigger,
      metric,
      value,
      threshold,
      detail,
      topProcess,
    }
    this.triggers.push(t)
    if (this.onTrigger) this.onTrigger(t)
    else {
      const c = severity === 'TAINTED' ? chalk.red.bold : chalk.yellow
      process.stderr.write(`${c(formatTrigger(t))}\n`)
    }
  }

  private requestImmediateProcSnap(): void {
    const now = Date.now()
    if (!this.snapFlagPath || now - this.snapCooldownMs < 5000) return
    this.snapCooldownMs = now
    try {
      writeFileSync(this.snapFlagPath, '1', 'utf8')
    }
    catch { /* ignore */ }
  }

  private handleNodeTick(): void {
    const now = Date.now()
    const freeMb = Math.round(os.freemem() / 1048576)
    this.samples++
    if (freeMb < this.minFreeRamMb) this.minFreeRamMb = freeMb
    this.freeRamHistory.push({ ms: now, mb: freeMb })
    while (this.freeRamHistory.length && now - this.freeRamHistory[0].ms > 10_000) {
      this.freeRamHistory.shift()
    }

    if (freeMb < THRESHOLDS.midTaintFreeRamMb) {
      this.requestImmediateProcSnap()
      this.emitTrigger('TAINTED', 'low-free-ram', 'freeRamMb', freeMb, `<${THRESHOLDS.midTaintFreeRamMb}`, 'critical swap/OOM risk', this.lastTopRamProc)
    }
    else if (freeMb < THRESHOLDS.midWarnFreeRamMb) {
      this.emitTrigger('WARN', 'low-free-ram', 'freeRamMb', freeMb, `<${THRESHOLDS.midWarnFreeRamMb}`, 'low free RAM', this.lastTopRamProc)
    }

    const recent = this.freeRamHistory.filter(h => now - h.ms <= 6000)
    if (recent.length >= 2) {
      const peak = Math.max(...recent.map(h => h.mb))
      const drop = peak - freeMb
      if (drop > this.maxFreeRamDropMb) this.maxFreeRamDropMb = drop
      if (drop >= THRESHOLDS.midTaintHardRamDropMb) {
        this.requestImmediateProcSnap()
        this.emitTrigger('TAINTED', 'ram-drop', 'freeRamDropMb', drop, `>=${THRESHOLDS.midTaintHardRamDropMb}`, `in <=6s (${peak}->${freeMb}MB)`, this.lastTopRamProc, `TAINTED:ram-drop:${Math.floor((now - this.runStartMs) / 15_000)}`)
      }
    }
  }

  private handleMemSample(s: HostMemSample): void {
    this.monitorSamples++
    if (s.availMb < this.minFreeRamMb) this.minFreeRamMb = s.availMb
    if (s.commitPct !== undefined) {
      if (this.maxCommitPct === undefined || s.commitPct > this.maxCommitPct) this.maxCommitPct = s.commitPct
      if (s.commitPct >= THRESHOLDS.midTaintCommitPct) {
        this.requestImmediateProcSnap()
        this.emitTrigger('TAINTED', 'commit-spike', 'commitUsedPct', `${s.commitPct}%`, `>=${THRESHOLDS.midTaintCommitPct}%`, `${s.commitUsedMb}/${s.commitLimMb}MB`, this.lastTopRamProc)
      }
      else if (s.commitPct >= THRESHOLDS.midWarnCommitPct) {
        this.emitTrigger('WARN', 'commit-spike', 'commitUsedPct', `${s.commitPct}%`, `>=${THRESHOLDS.midWarnCommitPct}%`, `${s.commitUsedMb}/${s.commitLimMb}MB`, this.lastTopRamProc)
      }
      this.prevMemCommitPct = s.commitPct
    }

    if (s.pagesOut !== undefined) {
      if (this.peakPagesOutPerSec === undefined || s.pagesOut > this.peakPagesOutPerSec) this.peakPagesOutPerSec = s.pagesOut
      if (s.pagesOut >= THRESHOLDS.midTaintPagesOutSustained) this.consecPagesOutHigh++
      else this.consecPagesOutHigh = 0
      const lowMemSwap = s.availMb < THRESHOLDS.midTaintFreeRamSwapGateMb || (s.commitPct ?? 0) >= THRESHOLDS.midWarnCommitPct
      if (s.pagesOut >= THRESHOLDS.midTaintPagesOutSpike && lowMemSwap) {
        this.requestImmediateProcSnap()
        this.emitTrigger('TAINTED', 'swap-pages-out', 'pagesOutPerSec', s.pagesOut, `>=${THRESHOLDS.midTaintPagesOutSpike}`, 'severe Windows pagefile write spike under memory pressure', this.lastTopRamProc, 'TAINTED:swap-pages-out-spike')
      }
      else if (this.consecPagesOutHigh >= 2 && lowMemSwap) {
        this.requestImmediateProcSnap()
        this.emitTrigger('TAINTED', 'swap-pages-out', 'pagesOutPerSec', s.pagesOut, `>=${THRESHOLDS.midTaintPagesOutSustained} (2x)`, 'sustained Windows pagefile write activity under memory pressure', this.lastTopRamProc, 'TAINTED:swap-pages-out-sustained')
      }
      else if (s.pagesOut >= THRESHOLDS.midWarnPagesOut) {
        this.emitTrigger('WARN', 'swap-pages-out', 'pagesOutPerSec', s.pagesOut, `>=${THRESHOLDS.midWarnPagesOut}`, lowMemSwap ? 'elevated pagefile write activity' : `disk/page write burst (avail=${s.availMb}MB, commit=${s.commitPct ?? '?'}%)`, this.lastTopRamProc)
      }
    }

    if (s.pagesIn !== undefined && (this.peakPagesInPerSec === undefined || s.pagesIn > this.peakPagesInPerSec)) {
      this.peakPagesInPerSec = s.pagesIn
    }

    if (s.pageReads !== undefined) {
      if (this.peakPageReadsPerSec === undefined || s.pageReads > this.peakPageReadsPerSec) this.peakPageReadsPerSec = s.pageReads
      if (s.pageReads >= THRESHOLDS.midTaintPageReadsSustained) this.consecPageReadsHigh++
      else this.consecPageReadsHigh = 0
      if (s.pageReads >= THRESHOLDS.midWarnPageReadsSustained) this.consecPageReadsWarn++
      else this.consecPageReadsWarn = 0
      // Windows Page Reads/sec includes memory-mapped jar/asset I/O during boot; only taint as swap thrashing when memory is tight or pages are being paged out.
      const swapThrashing = s.availMb < THRESHOLDS.midTaintFreeRamSwapGateMb || (s.pagesOut ?? 0) >= THRESHOLDS.midWarnPagesOut || (s.commitPct ?? 0) >= THRESHOLDS.midWarnCommitPct
      if (this.consecPageReadsHigh >= 2 && swapThrashing) {
        this.requestImmediateProcSnap()
        this.emitTrigger('TAINTED', 'page-reads-spike', 'pageReadsPerSec', s.pageReads, `>=${THRESHOLDS.midTaintPageReadsSustained} (2x)`, 'sustained hard page faults / swap-in thrashing', this.lastTopRamProc)
      }
      else if (this.consecPageReadsWarn >= 2) {
        this.emitTrigger('WARN', 'page-reads-spike', 'pageReadsPerSec', s.pageReads, `>=${THRESHOLDS.midWarnPageReadsSustained} (2x)`, `hard page faults (avail=${s.availMb}MB; includes cold jar/mmap reads)`, this.lastTopRamProc)
      }
    }

    if (this.prevMemAvailMb !== undefined && s.availMb < this.prevMemAvailMb) {
      const drop = this.prevMemAvailMb - s.availMb
      if (drop >= THRESHOLDS.midTaintUnexplainedRamDropMb) {
        this.requestImmediateProcSnap()
      }
    }
    this.prevMemAvailMb = s.availMb
  }

  private handleProcSample(p: HostProcSample): void {
    if (p.topRam.length) this.lastTopRamProc = p.topRam[0]
    this.monitorOtherCpuSec = round(this.monitorOtherCpuSec + Math.max(0, p.nonMcCpuSec), 1)

    for (const c of p.topCpu) {
      const key = `${c.name}:${c.pid}`
      const prev = this.competitorCpu.get(key)
      this.competitorCpu.set(key, {
        ...c,
        cpuSecDelta: round((prev?.cpuSecDelta ?? 0) + (c.cpuSecDelta ?? 0), 2),
      })
    }

    const afterJvm = this.jvmStartedFn() || Date.now() - this.runStartMs > 20_000
    const bucket = Math.floor((Date.now() - this.runStartMs) / 20_000)

    if (afterJvm) {
      if (this.maxNonMcCpuPct === undefined || p.nonMcCpuPct > this.maxNonMcCpuPct) {
        this.maxNonMcCpuPct = p.nonMcCpuPct
      }
      if (p.nonMcCpuPct >= THRESHOLDS.midTaintNonMcCpuPct) {
        this.emitTrigger('TAINTED', 'non-mc-cpu-spike', 'nonMcCpuPct', `${p.nonMcCpuPct}%`, `>=${THRESHOLDS.midTaintNonMcCpuPct}%`, `dt=${p.dtSec}s otherCpu=${p.nonMcCpuSec}s`, p.topCpu[0], `TAINTED:non-mc-cpu-spike:${bucket}`)
      }
      else if (p.nonMcCpuPct >= THRESHOLDS.midWarnNonMcCpuPct) {
        this.emitTrigger('WARN', 'non-mc-cpu-spike', 'nonMcCpuPct', `${p.nonMcCpuPct}%`, `>=${THRESHOLDS.midWarnNonMcCpuPct}%`, `dt=${p.dtSec}s otherCpu=${p.nonMcCpuSec}s`, p.topCpu[0], `WARN:non-mc-cpu-spike:${bucket}`)
      }

      const hot = p.topCpu.find(c => (c.cpuPct ?? 0) >= THRESHOLDS.midTaintSingleProcCpuPct && !/^(?:prismlauncher|crashassistant|relauncher|pnpm|node)$/i.test(c.name))
      if (hot) {
        this.emitTrigger('TAINTED', 'competing-process-cpu', `${hot.name}.cpuPct`, `${hot.cpuPct}%`, `>=${THRESHOLDS.midTaintSingleProcCpuPct}%`, `single non-MC process dt=${p.dtSec}s`, hot, `TAINTED:competing-proc-cpu:${hot.name}:${hot.pid}`)
      }
    }

    if (p.memCompDeltaWsMb >= THRESHOLDS.midTaintMemCompGrowMb) {
      this.emitTrigger('TAINTED', 'memory-compression-spike', 'memCompDeltaWsMb', p.memCompDeltaWsMb, `>=${THRESHOLDS.midTaintMemCompGrowMb}`, `Memory Compression WS=${p.memCompWsMb}MB`, p.topRam[0])
    }

    for (const g of p.bigRamGrowers) {
      if (/^(?:prismlauncher|crashassistant|relauncher|Memory Compression)$/i.test(g.name)) continue
      const why = g.isNew ? 'new high-RAM process' : 'rapid non-MC RAM growth'
      this.emitTrigger('TAINTED', 'competing-process-ram', `${g.name}.${g.isNew ? 'wsMb' : 'deltaPmMb'}`, g.isNew ? `${g.wsMb}MB` : `+${Math.max(g.deltaWsMb ?? 0, g.deltaPmMb ?? 0)}MB`, `>=${THRESHOLDS.midTaintProcRamGrowMb}MB`, why, g, `TAINTED:competing-proc-ram:${g.name}:${g.pid}`)
    }

    if (this.lastCommitPct !== undefined && this.prevMemCommitPct !== undefined && this.prevMemCommitPct - this.lastCommitPct >= THRESHOLDS.midTaintCommitJumpPct) {
      const unexplained = p.mcDeltaPmMb < 1024
      if (unexplained) {
        this.emitTrigger('TAINTED', 'commit-spike', 'commitJumpPct', `+${round(this.prevMemCommitPct - this.lastCommitPct, 1)}%`, `>=${THRESHOLDS.midTaintCommitJumpPct}%`, `mcDeltaPm=${p.mcDeltaPmMb}MB`, p.bigRamGrowers[0] ?? p.topRam[0], `TAINTED:commit-jump:${bucket}`)
      }
    }
    this.lastCommitPct = this.prevMemCommitPct
  }

  start(): void {
    this.handleNodeTick()
    this.nodeTimer = setInterval(() => this.handleNodeTick(), 1000)

    if (process.platform !== 'win32') return

    const snapFlag = join(os.tmpdir(), `mc-bench-snap-${this.selfPid}-${Date.now()}.flag`)
    const scriptPath = join(os.tmpdir(), `mc-bench-mon-${this.selfPid}-${Date.now()}.ps1`)
    this.snapFlagPath = snapFlag
    const psFlagLit = snapFlag.replace(/'/g, "''")

    const script = `$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$selfPid = ${this.selfPid}
$snapFlag = '${psFlagLit}'
$cores = [math]::Max(1, [Environment]::ProcessorCount)
$pcAvail = New-Object Diagnostics.PerformanceCounter('Memory','Available MBytes')
$pcCommit = New-Object Diagnostics.PerformanceCounter('Memory','% Committed Bytes In Use')
$pcCommitB = New-Object Diagnostics.PerformanceCounter('Memory','Committed Bytes')
$pcCommitL = New-Object Diagnostics.PerformanceCounter('Memory','Commit Limit')
$pcOut = New-Object Diagnostics.PerformanceCounter('Memory','Pages Output/sec')
$pcIn = New-Object Diagnostics.PerformanceCounter('Memory','Pages Input/sec')
$pcRd = New-Object Diagnostics.PerformanceCounter('Memory','Page Reads/sec')
$null = $pcOut.NextValue(); $null = $pcIn.NextValue(); $null = $pcRd.NextValue()

$procRole = @{}
$prevCpu = @{}
$prevWs = @{}
$prevPm = @{}
$prevMemCompWs = 0
$prevMcWs = 0
$prevMcPm = 0
$prevMcCpu = 0
$lastProcTime = Get-Date
$hasBaseline = $false

function Emit-Json($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}

function Sample-Procs {
  $now = Get-Date
  $dt = [math]::Max(0.5, ($now - $script:lastProcTime).TotalSeconds)
  $script:lastProcTime = $now
  $procs = Get-Process
  $mcCpu = 0.0; $mcWs = 0; $mcPm = 0; $mcPid = $null
  $nonMcCpu = 0.0; $memCompWs = 0
  $cpuList = @(); $ramList = @(); $growers = @()
  $curCpu = @{}; $curWs = @{}; $curPm = @{}
  foreach ($p in $procs) {
    $id = $p.Id
    if ($id -eq $PID -or $id -eq $selfPid) { continue }
    $name = $p.ProcessName
    if ($name -in @('Idle','System','Registry')) { continue }
    $ws = [int][math]::Round($p.WorkingSet64 / 1MB)
    $pm = [int][math]::Round($p.PrivateMemorySize64 / 1MB)
    $curWs[$id] = $ws; $curPm[$id] = $pm
    if ($name -eq 'Memory Compression') { $memCompWs = $ws; continue }
    $role = 'other'
    if ($name -in @('java','javaw')) {
      if (-not $script:procRole.ContainsKey($id)) {
        try {
          $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
          $cl = if ($cim -and $cim.CommandLine) { $cim.CommandLine.ToLower() } else { '' }
          if (($cl.Contains('relaunchmainwrapper') -or $cl.Contains('org.prismlauncher.entrypoint') -or $cl.Contains('cleanroom-relauncher') -or $cl.Contains('net.minecraft.launchwrapper.launch')) -and -not $cl.Contains('crash_assistant') -and -not $cl.Contains('mctools.reducer.server')) {
            $script:procRole[$id] = 'mc'
          } else {
            $script:procRole[$id] = 'other'
          }
        } catch { $script:procRole[$id] = 'other' }
      }
      $role = $script:procRole[$id]
    }
    $cpu = $null; $dc = 0.0
    try {
      $cpu = [double]$p.TotalProcessorTime.TotalSeconds
      $curCpu[$id] = $cpu
      if ($script:hasBaseline -and $script:prevCpu.ContainsKey($id)) {
        $dc = [math]::Max(0.0, $cpu - $script:prevCpu[$id])
      } elseif ($script:hasBaseline -and -not $script:prevCpu.ContainsKey($id)) {
        $dc = $cpu
      }
    } catch {}
    if ($role -eq 'mc') {
      $mcPid = $id; $mcWs += $ws; $mcPm += $pm; if ($cpu -ne $null) { $mcCpu += $cpu }
      continue
    }
    $dWs = if ($script:hasBaseline -and $script:prevWs.ContainsKey($id)) { $ws - $script:prevWs[$id] } else { 0 }
    $dPm = if ($script:hasBaseline -and $script:prevPm.ContainsKey($id)) { $pm - $script:prevPm[$id] } else { 0 }
    $isNew = $script:hasBaseline -and -not $script:prevPm.ContainsKey($id)
    $nonMcCpu += $dc
    if ($dc -gt 0.25) {
      $cpuList += [ordered]@{ name=$name; pid=$id; cpuSecDelta=[math]::Round($dc,2); cpuPct=[math]::Round(($dc / ($dt * $cores)) * 100,1); wsMb=$ws; pmMb=$pm; deltaWsMb=$dWs; deltaPmMb=$dPm }
    }
    $ramList += [ordered]@{ name=$name; pid=$id; wsMb=$ws; pmMb=$pm; deltaWsMb=$dWs; deltaPmMb=$dPm }
    if ($script:hasBaseline) {
      if (($isNew -and ($ws -ge 384 -or $pm -ge 512)) -or $dWs -ge ${THRESHOLDS.midTaintProcRamGrowMb} -or $dPm -ge ${THRESHOLDS.midTaintProcRamGrowMb}) {
        $growers += [ordered]@{ name=$name; pid=$id; wsMb=$ws; pmMb=$pm; deltaWsMb=$dWs; deltaPmMb=$dPm; isNew=$isNew; cpuPct=[math]::Round(($dc / ($dt * $cores)) * 100,1) }
      }
    }
  }
  $mcDeltaWs = if ($script:hasBaseline) { $mcWs - $script:prevMcWs } else { 0 }
  $mcDeltaPm = if ($script:hasBaseline) { $mcPm - $script:prevMcPm } else { 0 }
  $mcDeltaCpu = if ($script:hasBaseline) { [math]::Max(0.0, $mcCpu - $script:prevMcCpu) } else { 0.0 }
  $memCompDelta = if ($script:hasBaseline) { $memCompWs - $script:prevMemCompWs } else { 0 }
  $script:prevCpu = $curCpu; $script:prevWs = $curWs; $script:prevPm = $curPm
  $script:prevMcWs = $mcWs; $script:prevMcPm = $mcPm; $script:prevMcCpu = $mcCpu; $script:prevMemCompWs = $memCompWs
  $first = -not $script:hasBaseline
  $script:hasBaseline = $true
  if ($first) { return }
  Emit-Json ([ordered]@{
    kind='proc'; ts=$now.ToUniversalTime().ToString('o'); dtSec=[math]::Round($dt,2);
    mcPid=$mcPid; mcWsMb=$mcWs; mcPmMb=$mcPm; mcDeltaWsMb=$mcDeltaWs; mcDeltaPmMb=$mcDeltaPm; mcDeltaCpuSec=[math]::Round($mcDeltaCpu,2);
    nonMcCpuSec=[math]::Round($nonMcCpu,2); nonMcCpuPct=[math]::Round(($nonMcCpu / ($dt * $cores)) * 100,1);
    memCompWsMb=$memCompWs; memCompDeltaWsMb=$memCompDelta;
    topCpu=@($cpuList | Sort-Object { $_.cpuSecDelta } -Descending | Select-Object -First 5);
    topRam=@($ramList | Sort-Object { $_.pmMb } -Descending | Select-Object -First 5);
    bigRamGrowers=@($growers | Select-Object -First 5)
  })
}

Sample-Procs
$tick = 0
while ($true) {
  for ($i = 0; $i -lt 6; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Path -LiteralPath $snapFlag) {
      Remove-Item -LiteralPath $snapFlag -Force -ErrorAction SilentlyContinue
      Sample-Procs
    }
  }
  $tick++
  Emit-Json ([ordered]@{
    kind='mem'; ts=(Get-Date).ToUniversalTime().ToString('o');
    availMb=[math]::Round($pcAvail.NextValue());
    commitPct=[math]::Round($pcCommit.NextValue(),1);
    commitUsedMb=[math]::Round($pcCommitB.NextValue()/1MB);
    commitLimMb=[math]::Round($pcCommitL.NextValue()/1MB);
    pagesOut=[math]::Round($pcOut.NextValue(),1);
    pagesIn=[math]::Round($pcIn.NextValue(),1);
    pageReads=[math]::Round($pcRd.NextValue(),1)
  })
  if ($tick % 3 -eq 0) { Sample-Procs }
}`

    try {
      writeFileSync(scriptPath, script, 'utf8')
      this.psScriptPath = scriptPath
      this.psChild = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      })
      this.psChild.stdout?.on('data', (chunk: Buffer) => {
        this.psBuf += chunk.toString('utf8')
        let nl: number
        while ((nl = this.psBuf.indexOf('\n')) !== -1) {
          const line = this.psBuf.slice(0, nl).trim()
          this.psBuf = this.psBuf.slice(nl + 1)
          if (!line.startsWith('{')) continue
          try {
            const parsed = JSON.parse(line) as HostMemSample | HostProcSample
            if (parsed.kind === 'mem') this.handleMemSample(parsed)
            else if (parsed.kind === 'proc') this.handleProcSample(parsed)
          }
          catch { /* ignore malformed line */ }
        }
      })
      this.psChild.on('error', () => {
        this.monitorMode = 'node-only'
      })
      this.psChild.on('exit', () => {
        this.psChild = undefined
      })
    }
    catch {
      this.monitorMode = 'node-only'
    }
  }

  private psScriptPath?: string

  async stop(): Promise<void> {
    if (this.nodeTimer) {
      clearInterval(this.nodeTimer)
      this.nodeTimer = undefined
    }
    const child = this.psChild
    this.psChild = undefined
    if (child) {
      await new Promise<void>((resolveStop) => {
        let done = false
        const finish = () => {
          if (done) return
          done = true
          resolveStop()
        }
        const killTimer = setTimeout(finish, 1500)
        child.once('exit', () => {
          clearTimeout(killTimer)
          finish()
        })
        try {
          child.kill()
        }
        catch {
          clearTimeout(killTimer)
          finish()
        }
      })
    }
    for (const p of [this.psScriptPath, this.snapFlagPath]) {
      if (p && existsSync(p)) {
        try {
          unlinkSync(p)
        }
        catch { /* ignore */ }
      }
    }
    this.psScriptPath = undefined
    this.snapFlagPath = undefined
  }

  getTriggers(): TaintTrigger[] {
    return [...this.triggers]
  }

  getTopCompetitors(limit = 5): ProcessSample[] {
    return [...this.competitorCpu.values()]
      .map(p => ({ ...p, cpuPct: undefined }))
      .sort((a, b) => (b.cpuSecDelta ?? 0) - (a.cpuSecDelta ?? 0))
      .slice(0, limit)
  }
}

function classifyContention(
  flareActive: boolean,
  hostCores: number,
  wallSec?: number,
  hostActiveCpuSec?: number,
  javawCpuSec?: number,
  minFreeRamMb?: number,
  samples = 0,
  extra?: {
    preflight?: PreflightSnapshot
    triggers?: TaintTrigger[]
    maxCommitPct?: number
    peakPagesOutPerSec?: number
    peakPagesInPerSec?: number
    peakPageReadsPerSec?: number
    maxNonMcCpuPct?: number
    maxFreeRamDropMb?: number
    monitorOtherCpuSec?: number
    monitorSamples?: number
    monitorMode?: 'win32-perfcounter' | 'node-only'
    topCompetitors?: ProcessSample[]
  },
): ContentionMetrics {
  const reasons: string[] = []
  const triggers: TaintTrigger[] = [...(extra?.triggers ?? [])]
  let otherCpuSec: number | undefined
  let contentionRatio: number | undefined
  if (wallSec && wallSec > 0 && hostActiveCpuSec !== undefined && javawCpuSec !== undefined) {
    // Includes PrismLauncher/pnpm/relauncher bootstrap CPU on short boots.
    otherCpuSec = round(Math.max(0, hostActiveCpuSec - javawCpuSec), 1)
    contentionRatio = round(otherCpuSec / (wallSec * hostCores), 3)
  }
  const noisyRatio = wallSec && wallSec < 120 ? 0.18 : 0.10
  let verdict: Verdict = samples > 0 ? 'CLEAN' : 'UNMEASURED'
  const bump = (next: Verdict, reason: string) => {
    if (!reasons.includes(reason)) reasons.push(reason)
    if (VERDICT_RANK[next] > VERDICT_RANK[verdict]) verdict = next
  }
  const postRunPush = (severity: 'WARN' | 'TAINTED', trigger: string, metric: string, value: number | string, threshold: number | string, detail?: string) => {
    if (triggers.some(t => t.trigger === trigger && t.severity === severity)) return
    triggers.push({
      timestamp: new Date().toISOString(),
      elapsedSec: wallSec ?? 0,
      phase: 'post-run',
      severity,
      trigger,
      metric,
      value,
      threshold,
      detail,
      topProcess: extra?.topCompetitors?.[0],
    })
  }

  for (const t of triggers) {
    const desc = `${t.phase}:${t.trigger} (${t.metric}=${t.value})`
    if (t.severity === 'TAINTED') bump('TAINTED', desc)
    else bump('NOISY', desc)
  }

  if (flareActive) {
    postRunPush('TAINTED', 'flare-active', 'flareActive', 'true', 'false', '~22-27% profiler overhead')
    bump('TAINTED', 'Flare profiler active (~22-27% overhead)')
  }
  if (minFreeRamMb !== undefined && minFreeRamMb < THRESHOLDS.midTaintFreeRamMb) {
    postRunPush('TAINTED', 'low-free-ram', 'minFreeRamMb', minFreeRamMb, `<${THRESHOLDS.midTaintFreeRamMb}`)
    bump('TAINTED', `minFreeRam=${minFreeRamMb}MB (<${THRESHOLDS.midTaintFreeRamMb}MB)`)
  }
  else if (minFreeRamMb !== undefined && minFreeRamMb < 2048) {
    bump('NOISY', `minFreeRam=${minFreeRamMb}MB (<2048MB)`)
  }
  if (contentionRatio !== undefined && contentionRatio > 0.25) {
    postRunPush('TAINTED', 'high-contention-ratio', 'contentionRatio', contentionRatio, '>0.25', `otherCpu=${otherCpuSec}s wall=${wallSec}s`)
    bump('TAINTED', `contentionRatio=${contentionRatio} (>0.25; includes launcher overhead on short runs)`)
  }
  else if (contentionRatio !== undefined && contentionRatio > noisyRatio) {
    bump('NOISY', `contentionRatio=${contentionRatio} (>${noisyRatio}; includes launcher overhead on short runs)`)
  }

  return {
    hostCores,
    wallSec,
    hostActiveCpuSec,
    otherCpuSec,
    monitorOtherCpuSec: extra?.monitorOtherCpuSec,
    contentionRatio,
    minFreeRamMb,
    maxCommitPct: extra?.maxCommitPct,
    peakPagesOutPerSec: extra?.peakPagesOutPerSec,
    peakPagesInPerSec: extra?.peakPagesInPerSec,
    peakPageReadsPerSec: extra?.peakPageReadsPerSec,
    maxNonMcCpuPct: extra?.maxNonMcCpuPct,
    maxFreeRamDropMb: extra?.maxFreeRamDropMb,
    samples,
    monitorSamples: extra?.monitorSamples,
    monitorMode: extra?.monitorMode,
    tainted: isTaintedVerdict(verdict),
    preflight: extra?.preflight,
    triggers: triggers.length ? triggers : undefined,
    topCompetitors: extra?.topCompetitors?.length ? extra.topCompetitors : undefined,
    verdict,
    reasons,
  }
}

/* --------------------------------------------------------------- snapshot */

async function captureSnapshot(opts: {
  label: string
  timing: SnapshotTiming
  runIndex?: number
  bootStartMs?: number
  reducerWallSec?: number
  hostActiveCpuSec?: number
  minFreeRamMb?: number
  samples?: number
  gcLive?: boolean
  injectedJfr?: boolean
  stopJfr?: boolean
  monitorExtra?: Parameters<typeof classifyContention>[7]
}): Promise<{ snapshot: BenchmarkSnapshot, filePath: string }> {
  if (!existsSync(DEBUG_LOG)) throw new Error(`Missing ${DEBUG_LOG}`)
  const dbg = parseDebugMetrics(readFileSync(DEBUG_LOG, 'utf8'))
  const maxSpanSec = Math.max(dbg.mcLoadTime, dbg.bootSpanSec ?? 0, 120)
  const gcFresh = existsSync(GC_LOG) && isGcLogFresh(DEBUG_LOG, GC_LOG, maxSpanSec, opts.bootStartMs)
  if (existsSync(GC_LOG) && !gcFresh) {
    process.stderr.write(chalk.yellow(`Warning: ignoring stale ${GC_LOG} (timestamp does not match ${DEBUG_LOG}).\n`))
  }
  // At-menu snapshots capture the whole boot right upon arrival (never clip --only runs at FML duration).
  // For post-boot/logs-only snapshots, only clip when VF/UT total (true JVM-relative uptime) is present.
  const maxUptime = opts.timing === 'at-menu'
    ? undefined
    : dbg.vfLoadTime
      ? dbg.vfLoadTime + 5
      : dbg.utLoadTime ? dbg.utLoadTime + 25 : undefined
  const gc = gcFresh ? parseGcWorkload(readFileSync(GC_LOG, 'utf8'), maxUptime) : undefined
  const cleanroomTimings = existsSync(CLEANROOM_DAT) ? parseCleanroomDat(readFileSync(CLEANROOM_DAT)) : undefined
  const proc = await queryGameProcessOnce()
  const timing: SnapshotTiming = proc ? opts.timing : 'logs-only'
  const perf = proc ? await queryMcPerf() : undefined
  const perfNum = extractPerfNum(perf)
  const live: LiveJvmInfo | undefined = proc || perf ? { perf, perfNum } : undefined

  mkdirSync(BENCH_DIR, { recursive: true })
  const suffix = opts.runIndex !== undefined ? `_r${opts.runIndex}` : ''
  const filePath = join(BENCH_DIR, `${timestampSlug()}_${sanitizeLabel(opts.label)}${suffix}.json`).replace(/\\/g, '/')

  // Stop JFR AFTER proc/perf capture but BEFORE GC.run so forced Full GC never pollutes the startup recording.
  let jfrFile: string | undefined
  if (opts.stopJfr && proc) {
    try {
      const jcmd = resolveJdkBin('jcmd')
      const dest = resolve(filePath.replace(/\.json$/, '.jfr'))
      await execa(jcmd, [String(proc.pid), 'JFR.stop', 'name=startup', `filename=${dest}`], { timeout: 30_000 })
      jfrFile = dest.replace(/\\/g, '/')
    }
    catch (e) {
      process.stderr.write(chalk.yellow(`Warning: JFR.stop failed: ${e instanceof Error ? e.message : String(e)}\n`))
    }
  }

  if (opts.gcLive && proc) {
    Object.assign(live!, await runGcLive(proc.pid))
  }
  const parity = readParity(timing, dbg, gc, gcFresh && Boolean(gc), opts.injectedJfr)
  const contention = classifyContention(
    parity.flareActive,
    os.cpus().length,
    opts.reducerWallSec ?? (dbg.mcLoadTime || undefined),
    opts.hostActiveCpuSec,
    proc?.totalCpuSec,
    opts.minFreeRamMb,
    opts.samples ?? 0,
    opts.monitorExtra,
  )

  const snapshot: BenchmarkSnapshot = {
    schemaVersion: 3,
    label: opts.label,
    timestamp: new Date().toISOString(),
    runIndex: opts.runIndex,
    parity,
    contention,
    trackA: {
      userCpuSec: proc?.userCpuSec,
      gc: gc
        ? {
            collector: gc.collector,
            reclaimedMb: gc.reclaimedMb,
            allocatedApproxMb: gc.allocatedApproxMb,
            peakLiveMb: gc.peakLiveMb,
            endLiveMb: gc.endLiveMb,
            humongousCount: gc.humongousCount,
            evacuationFailures: gc.evacuationFailures,
          }
        : undefined,
      gcLiveHeapMb: live?.gcLiveHeapMb,
      metaspaceUsedMb: live?.metaspaceUsedMb ?? perfNum?.metaUsedMb,
      loadedClasses: perfNum?.loadedClasses,
      atlasWidth: dbg.atlasWidth,
      atlasHeight: dbg.atlasHeight,
      atlasVramMb: dbg.atlasVramMb,
      tconTexturesCount: dbg.tconTexturesCount,
      vfPermanentModels: dbg.vfPermanentModels,
      vfPreloadedSprites: dbg.vfPreloadedSprites,
      cleanMixCount: dbg.cleanMixCount,
    },
    trackB: {
      vfLoadTime: dbg.vfLoadTime,
      utLoadTime: dbg.utLoadTime,
      fmlLoadTime: dbg.fmlLoadTime,
      mcLoadTime: dbg.mcLoadTime,
      reducerWallSec: opts.reducerWallSec,
      stwSec: gc?.totalPauseSec,
      pauseCount: gc?.pauseCount,
      maxPauseMs: gc?.maxPauseMs,
      peakBeforeMb: gc?.peakBeforeMb,
      committedMaxMb: gc?.committedMaxMb,
      kernelCpuSec: proc?.kernelCpuSec,
      pageFaults: proc?.pageFaults,
      rssMb: proc?.rssMb,
      peakRssMb: proc?.peakRssMb,
      privateMb: proc?.privateMb,
      readMb: proc?.readMb,
      writeMb: proc?.writeMb,
      phases: dbg.phases,
      modSteps: dbg.modSteps,
      cleanMixMaxSec: dbg.cleanMixMaxSec,
      cleanroomTimings,
      cleanroomDiscoveryMs: dbg.cleanroomDiscoveryMs,
      fermiumScanMs: dbg.fermiumScanMs,
      vfItemBakeSec: dbg.vfItemBakeSec,
      resourceReloads: dbg.resourceReloads,
      resourceReloadSec: dbg.resourceReloadSec,
      ctRecipeActionsSec: dbg.ctRecipeActionsSec,
    },
    proc,
    live,
    jfrFile,
  }

  writeFileSync(filePath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
  return { snapshot, filePath }
}

function printSnapshotSummary(s: BenchmarkSnapshot, filePath: string): void {
  const tainted = isSnapshotTainted(s)
  const vColor = s.contention.verdict === 'CLEAN'
    ? chalk.green
    : s.contention.verdict === 'NOISY'
      ? chalk.yellow
      : tainted ? chalk.red.bold : chalk.gray
  process.stdout.write(`${chalk.bold('Saved:')} ${filePath}\n`)
  process.stdout.write(`${chalk.cyan('Track C (Validity):')} ${vColor(s.contention.verdict)}${tainted ? chalk.red.bold(' [EXCLUDED FROM CLEAN DELTAS]') : ''} | timing=${s.parity.snapshotTiming} | mods=${s.parity.modCount} (${s.parity.modRosterHash}) | xmx=${s.parity.xmxMb ?? '?'}MB | jfr=${s.parity.jfrActive} | flare=${s.parity.flareActive} | probezs=${s.parity.probeZsSec ?? '?'}s\n`)
  if (s.contention.reasons.length) process.stdout.write(`  reasons: ${s.contention.reasons.join('; ')}\n`)
  if (s.contention.triggers?.length) {
    process.stdout.write(`  ${chalk.bold('triggers:')}\n`)
    for (const t of s.contention.triggers) {
      const c = t.severity === 'TAINTED' ? chalk.red : chalk.yellow
      process.stdout.write(`    ${c(formatTrigger(t))}\n`)
    }
  }
  if (s.contention.contentionRatio !== undefined) {
    const monStr = s.contention.maxCommitPct !== undefined
      ? ` | maxCommit=${s.contention.maxCommitPct}% | peakPagesOut=${s.contention.peakPagesOutPerSec ?? '?'}/s | peakPageReads=${s.contention.peakPageReadsPerSec ?? '?'}/s | maxNonMcCpu=${s.contention.maxNonMcCpuPct ?? '?'}%`
      : ''
    process.stdout.write(`  hostActive=${s.contention.hostActiveCpuSec}s | otherCpu=${s.contention.otherCpuSec}s | ratio=${s.contention.contentionRatio} | minFreeRam=${s.contention.minFreeRamMb}MB${monStr}\n`)
  }
  if (s.contention.topCompetitors?.length) {
    process.stdout.write(`  topCompetitors: ${s.contention.topCompetitors.slice(0, 3).map(formatProc).join(' ; ')}\n`)
  }
  const gc = s.trackA.gc
  const cpuNote = s.parity.snapshotTiming === 'post-boot-live' && s.trackA.userCpuSec !== undefined ? ' (includes post-menu!)' : ''
  process.stdout.write(`${chalk.cyan('Track A (Workload):')} userCpu=${s.trackA.userCpuSec ?? 'n/a'}s${cpuNote} | alloc~=${gc?.allocatedApproxMb ?? 'n/a'}MB (reclaimed=${gc?.reclaimedMb ?? 'n/a'}MB) | peakLive=${gc?.peakLiveMb ?? 'n/a'}MB | endLive=${gc?.endLiveMb ?? 'n/a'}MB | gcLive=${s.trackA.gcLiveHeapMb ?? 'n/a'}MB | meta=${s.trackA.metaspaceUsedMb ?? 'n/a'}MB | cls=${s.trackA.loadedClasses ?? 'n/a'} | humongous=${gc?.humongousCount ?? 'n/a'} | evacFail=${gc?.evacuationFailures ?? 'n/a'}\n`)
  process.stdout.write(`${chalk.cyan('Track B (Wall/RAM):')} VF=${s.trackB.vfLoadTime ?? '?'}s | UT=${s.trackB.utLoadTime ?? '?'}s | FML=${s.trackB.fmlLoadTime ?? '?'}s | STW=${s.trackB.stwSec ?? '?'}s (${s.trackB.pauseCount ?? '?'} pauses) | rss=${s.trackB.rssMb ?? '?'}MB | priv=${s.trackB.privateMb ?? '?'}MB | kern=${s.trackB.kernelCpuSec ?? '?'}s | pf=${s.trackB.pageFaults ?? '?'}\n`)
  if (s.jfrFile) process.stdout.write(`${chalk.cyan('JFR:')} ${s.jfrFile}\n`)
}

/* -------------------------------------------------------------------- run */

async function runBenchmark(label: string, opts: { runs: number, jfr: boolean, gcLive: boolean, json: boolean, abortOnContention: boolean, allowTainted: boolean, forward: string[] }): Promise<void> {
  // Always run host pre-flight check before touching relauncher.json or launching MC.
  const preflight = await runPreflightCheck()
  if (!opts.json) printPreflightSummary(preflight)
  if (preflight.verdict === 'TAINTED') {
    const msg = `TAINTED pre-flight host conditions detected — benchmark data may be distorted by RAM pressure, Windows swap, or background CPU load.`
    if (opts.abortOnContention && !opts.allowTainted) {
      throw new Error(`${msg} Aborting because --abort-on-contention is set (override with --allow-tainted).`)
    }
    if (!opts.json) {
      process.stderr.write(chalk.red.bold(`WARNING: ${msg} Continuing (run will be flagged TAINTED).\n`))
    }
  }
  else if (preflight.verdict === 'WARN' && !opts.json) {
    process.stderr.write(chalk.yellow(`WARNING: Elevated host load/memory pressure detected before launch.\n`))
  }

  const savedPaths: string[] = []
  let origRelauncher: string | null = null
  let restored = false
  let injectedJfr = false
  let wroteSkipSentinel = false
  let activeMonitor: HostMonitor | undefined

  const removeSkipSentinel = () => {
    if (!wroteSkipSentinel) return
    wroteSkipSentinel = false
    try {
      unlinkSync(SKIP_PRELAUNCH_FILE)
    }
    catch { /* ignore */ }
  }
  const restoreRelauncher = () => {
    if (origRelauncher !== null && !restored) {
      restored = true
      writeFileSync(RELAUNCHER_CFG, origRelauncher, 'utf8')
      process.stdout.write(chalk.gray(`Restored original ${RELAUNCHER_CFG} bytes.\n`))
    }
  }
  const cleanup = () => {
    removeSkipSentinel()
    restoreRelauncher()
    if (activeMonitor) void activeMonitor.stop()
  }
  const onSignal = (sig: NodeJS.Signals) => {
    cleanup()
    process.exit(sig === 'SIGINT' ? 130 : 143)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)

  try {
    mkdirSync('logs', { recursive: true })
    writeFileSync(SKIP_PRELAUNCH_FILE, JSON.stringify({
      pid: process.pid,
      expiresAt: Date.now() + Math.max(opts.runs, 1) * 15 * 60_000,
      once: false,
    }), 'utf8')
    wroteSkipSentinel = true

    if (existsSync(RELAUNCHER_CFG)) {
      const raw = readFileSync(RELAUNCHER_CFG, 'utf8')
      const cfg = JSON.parse(raw) as Record<string, unknown>
      const curArgs = typeof cfg.args === 'string' ? cfg.args : ''
      const needGc = !curArgs.includes('-Xlog:gc')
      const needJfr = opts.jfr && !curArgs.includes('StartFlightRecording')
      injectedJfr = opts.jfr
      if (needGc || needJfr) {
        origRelauncher = raw
        const additions: string[] = []
        if (needGc) {
          mkdirSync('logs', { recursive: true })
          additions.push(GC_FLAG_JAVA9)
        }
        if (needJfr) additions.push(JFR_FLAG)
        cfg.args = `${curArgs.trim()} ${additions.join(' ')}`.trim()
        writeFileSync(RELAUNCHER_CFG, JSON.stringify(cfg, null, 2), 'utf8')
        process.stdout.write(chalk.cyan(`Temporarily injected ${additions.length} flag(s) into ${RELAUNCHER_CFG} (will byte-restore on exit/signal).\n`))
      }
    }

    for (let i = 1; i <= opts.runs; i++) {
      // Remove stale gc.log before launch so JVM creation marks exact inner-JVM start time.
      if (existsSync(GC_LOG)) {
        try {
          unlinkSync(GC_LOG)
        }
        catch { /* ignore */ }
      }
      const runPreflight = i === 1 ? preflight : await runPreflightCheck()
      if (i > 1 && !opts.json) printPreflightSummary(runPreflight)
      const fallbackCpuStart = cpuTotals()
      let jvmCpuStart: { active: number, idle: number } | undefined
      let jvmStartMs: number | undefined
      const jvmTimer = setInterval(() => {
        if (!jvmCpuStart && existsSync(GC_LOG)) {
          jvmCpuStart = cpuTotals()
          jvmStartMs = Date.now()
        }
      }, 1000)

      const t0 = Date.now()
      const monitor = new HostMonitor(
        t0,
        () => jvmStartMs !== undefined,
        runPreflight.triggers,
      )
      activeMonitor = monitor
      monitor.start()

      const args = ['reducer', 'restart', '--menu', ...opts.forward]
      process.stdout.write(chalk.gray(`$ pnpm ${args.join(' ')}\n`))
      const procRes = await execa('pnpm', args, { stdio: 'inherit', reject: false })
      clearInterval(jvmTimer)
      await monitor.stop()
      activeMonitor = undefined
      const endMs = Date.now()
      const reducerWallSec = round((endMs - t0) / 1000, 2)
      const measureWallSec = jvmStartMs ? round((endMs - jvmStartMs) / 1000, 2) : reducerWallSec
      const cpuStart = jvmCpuStart ?? fallbackCpuStart
      const cpuEnd = cpuTotals()
      const hostActiveCpuSec = round(Math.max(0, cpuEnd.active - cpuStart.active) / 1000, 1)

      if (procRes.exitCode !== 0) {
        throw new Error(`reducer restart exited with ${procRes.exitCode}`)
      }
      if (!existsSync(GC_LOG)) {
        process.stderr.write(chalk.yellow(`WARN: ${GC_LOG} was not created during launch — check if PreLaunchCommand or JVM args stripped -Xlog:gc*.\n`))
      }

      const { snapshot, filePath } = await captureSnapshot({
        label,
        timing: 'at-menu',
        runIndex: opts.runs > 1 ? i : undefined,
        bootStartMs: jvmStartMs ?? t0,
        reducerWallSec: measureWallSec,
        hostActiveCpuSec,
        minFreeRamMb: monitor.minFreeRamMb,
        samples: monitor.samples,
        gcLive: opts.gcLive,
        injectedJfr,
        stopJfr: opts.jfr,
        monitorExtra: {
          preflight: runPreflight,
          triggers: monitor.getTriggers(),
          maxCommitPct: monitor.maxCommitPct,
          peakPagesOutPerSec: monitor.peakPagesOutPerSec,
          peakPagesInPerSec: monitor.peakPagesInPerSec,
          peakPageReadsPerSec: monitor.peakPageReadsPerSec,
          maxNonMcCpuPct: monitor.maxNonMcCpuPct,
          maxFreeRamDropMb: monitor.maxFreeRamDropMb,
          monitorOtherCpuSec: monitor.monitorOtherCpuSec,
          monitorSamples: monitor.monitorSamples,
          monitorMode: monitor.monitorMode,
          topCompetitors: monitor.getTopCompetitors(),
        },
      })
      savedPaths.push(filePath)
      if (!opts.json) printSnapshotSummary(snapshot, filePath)
    }
  }
  finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    cleanup()
  }

  if (opts.json && savedPaths.length) {
    const snaps = savedPaths.map(p => JSON.parse(readFileSync(p, 'utf8')) as BenchmarkSnapshot)
    process.stdout.write(`${JSON.stringify(snaps.length === 1 ? snaps[0] : snaps, null, 2)}\n`)
  }
  if (savedPaths.length > 1 && !opts.json) {
    const snaps = savedPaths.map(p => JSON.parse(readFileSync(p, 'utf8')) as BenchmarkSnapshot)
    const cleanSnaps = snaps.filter(s => !isSnapshotTainted(s))
    const taintedCount = snaps.length - cleanSnaps.length
    const pool = cleanSnaps.length ? cleanSnaps : snaps
    const vf = pool.map(s => s.trackB.vfLoadTime ?? s.trackB.mcLoadTime)
    const u = pool.map(s => s.trackA.userCpuSec).filter((x): x is number => x !== undefined)
    const tag = cleanSnaps.length ? `${cleanSnaps.length}/${snaps.length} clean` : `ALL ${snaps.length} TAINTED`
    process.stdout.write(`\n${chalk.bold(`Summary (${tag}):`)} load median=${round(median(vf), 2)}s (IQR ${round(iqr(vf), 2)}s)${u.length ? ` | userCpu median=${round(median(u), 2)}s (IQR ${round(iqr(u), 2)}s)` : ''}${taintedCount > 0 && cleanSnaps.length > 0 ? chalk.yellow(` (excluded ${taintedCount} tainted)`) : ''}\n`)
  }
}

/* ---------------------------------------------------------------- compare */

function loadSnapshotArgs(args: string[]): BenchmarkSnapshot[] {
  const out: BenchmarkSnapshot[] = []
  for (const arg of args) {
    const direct = resolve(arg)
    if (existsSync(direct)) {
      out.push(JSON.parse(readFileSync(direct, 'utf8')) as BenchmarkSnapshot)
      continue
    }
    const inDir = resolve(BENCH_DIR, arg)
    if (existsSync(inDir)) {
      out.push(JSON.parse(readFileSync(inDir, 'utf8')) as BenchmarkSnapshot)
      continue
    }
    if (existsSync(BENCH_DIR)) {
      const files = readdirSync(BENCH_DIR).filter(f => f.endsWith('.json')).sort()
      const exactLabel = files.filter((f) => {
        const stem = f.replace(/^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}_/, '').replace(/(?:_r\d+)?\.json$/, '')
        return stem === sanitizeLabel(arg)
      })
      if (exactLabel.length) {
        for (const f of exactLabel) out.push(JSON.parse(readFileSync(join(BENCH_DIR, f), 'utf8')) as BenchmarkSnapshot)
        continue
      }
      const partial = files.filter(f => f.includes(arg))
      if (partial.length === 1) {
        out.push(JSON.parse(readFileSync(join(BENCH_DIR, partial[0]), 'utf8')) as BenchmarkSnapshot)
        continue
      }
      if (partial.length > 1) {
        throw new Error(`Ambiguous snapshot selector "${arg}" matches ${partial.length} files: ${partial.slice(0, 5).join(', ')}`)
      }
    }
    throw new Error(`Snapshot not found: ${arg}`)
  }
  return out
}

function parityMismatches(base: BenchmarkSnapshot[], cand: BenchmarkSnapshot[]): string[] {
  const all = [...base, ...cand]
  const ref = base[0].parity
  const diffs: string[] = []
  const check = (key: string, fn: (p: ParityInfo) => string | number | boolean | undefined) => {
    const vals = [...new Set(all.map(s => String(fn(s.parity))))]
    if (vals.length > 1) diffs.push(`${key}: ${vals.join(' vs ')} (ref=${String(fn(ref))})`)
  }
  check('modCount', p => p.modCount)
  check('modRosterHash', p => p.modRosterHash)
  check('xmxMb', p => p.xmxMb)
  check('jvmArgs', p => p.jvmArgsNormalized)
  check('flareActive', p => p.flareActive)
  check('jfrActive', p => p.jfrActive)
  check('probeZsActive', p => p.probeZsActive)
  check('snapshotTiming', p => p.snapshotTiming)
  return diffs
}

function formatRow(label: string, bVals: number[], cVals: number[], unit: string, opts: { noiseFloor?: number, singleRunFloor?: number, lowerBetter?: boolean } = {}): string | null {
  if (!bVals.length || !cVals.length) return null
  const bm = median(bVals)
  const cm = median(cVals)
  const bIqr = iqr(bVals)
  const cIqr = iqr(cVals)
  const delta = cm - bm
  const pct = bm !== 0 ? (delta / bm) * 100 : 0
  const singleFloor = bVals.length < 2 || cVals.length < 2 ? (opts.singleRunFloor ?? 0) : 0
  const floor = Math.max(bIqr, cIqr, opts.noiseFloor ?? 0, singleFloor)
  const inNoise = floor > 0 && Math.abs(delta) < floor
  const sign = delta > 0 ? '+' : ''
  const bStr = bVals.length > 1 ? `${round(bm, 1)}${unit} (iqr ${round(bIqr, 1)})` : `${round(bm, 1)}${unit}`
  const cStr = cVals.length > 1 ? `${round(cm, 1)}${unit} (iqr ${round(cIqr, 1)})` : `${round(cm, 1)}${unit}`
  const dStr = `${sign}${round(delta, 1)}${unit} (${sign}${round(pct, 1)}%)`
  const badge = delta === 0
    ? ''
    : inNoise
      ? chalk.gray(' [within noise]')
      : (opts.lowerBetter !== false ? delta < 0 : delta > 0) ? chalk.green(' ✔') : chalk.red(' ▲')
  return `  ${label.padEnd(28)} ${bStr.padStart(18)}  →  ${cStr.padStart(18)}   ${dStr}${badge}`
}

function compareSnapshots(baseArgs: string[], candArgs: string[], allowMismatch: boolean, includeTainted: boolean): void {
  const rawBase = loadSnapshotArgs(baseArgs)
  const rawCand = loadSnapshotArgs(candArgs)
  const taintedBase = rawBase.filter(isSnapshotTainted)
  const taintedCand = rawCand.filter(isSnapshotTainted)
  const allTainted = [...taintedBase, ...taintedCand]

  const base = includeTainted ? rawBase : rawBase.filter(s => !isSnapshotTainted(s))
  const cand = includeTainted ? rawCand : rawCand.filter(s => !isSnapshotTainted(s))

  const bLabels = [...new Set(rawBase.map(s => s.label))].join(', ')
  const cLabels = [...new Set(rawCand.map(s => s.label))].join(', ')
  process.stdout.write(`${chalk.bold('Benchmark Compare:')} ${bLabels} (n=${base.length}/${rawBase.length})  vs  ${cLabels} (n=${cand.length}/${rawCand.length})\n`)

  if (allTainted.length) {
    const header = includeTainted
      ? chalk.red.bold(`\n[TAINTED RUNS INCLUDED — deltas may be distorted by host contention / swap!]\n`)
      : chalk.yellow.bold(`\n[EXCLUDED ${allTainted.length} TAINTED RUN(S) FROM BASELINE/DELTAS]\n`)
    process.stdout.write(header)
    for (const w of allTainted) {
      const trigStr = w.contention.triggers?.filter(t => t.severity === 'TAINTED').map(formatTrigger).join(' | ')
      process.stdout.write(`  - ${w.label}: ${w.contention.verdict} (${trigStr || w.contention.reasons.join('; ')})\n`)
    }
    if (!includeTainted && (!base.length || !cand.length)) {
      process.stdout.write(chalk.red(`\nCannot compute clean delta: ${!base.length ? 'baseline' : 'candidate'} has 0 untainted runs. Re-run cleanly or pass --include-tainted.\n`))
      process.exitCode = 1
      return
    }
  }

  const mismatches = parityMismatches(base, cand)
  const noisyWarnings = [...base, ...cand].filter(s => s.contention.verdict === 'NOISY')
  const unmeasured = [...base, ...cand].filter(s => s.contention.verdict === 'UNMEASURED')

  if (mismatches.length) {
    process.stdout.write(chalk.red(`\n[PARITY MISMATCH]\n  - ${mismatches.join('\n  - ')}\n`))
    if (!allowMismatch) {
      process.stdout.write(chalk.yellow('Re-run with --allow-mismatch to view deltas anyway (verdicts remain invalid).\n'))
      process.exitCode = 1
      return
    }
  }
  if (noisyWarnings.length) {
    process.stdout.write(chalk.yellow(`\n[CONTENTION WARNING — NOISY]\n`))
    for (const w of noisyWarnings) {
      process.stdout.write(`  - ${w.label}: ${w.contention.verdict} (${w.contention.reasons.join('; ')})\n`)
    }
  }
  if (unmeasured.length) {
    process.stdout.write(chalk.gray(`\n[UNMEASURED] ${unmeasured.length} snapshot(s) came from \`record\` without live host contention sampling.\n`))
  }

  const pick = (arr: BenchmarkSnapshot[], fn: (s: BenchmarkSnapshot) => number | undefined) =>
    arr.map(fn).filter((v): v is number => v !== undefined && Number.isFinite(v))

  process.stdout.write(`\n${chalk.cyan.bold('Track A — Contention-Resilient Workload')}\n`)
  const trackARows = [
    formatRow('UserModeTime (CPU)', pick(base, s => s.trackA.userCpuSec), pick(cand, s => s.trackA.userCpuSec), 's', { singleRunFloor: 5 }),
    formatRow('Allocated (approx)', pick(base, s => s.trackA.gc?.allocatedApproxMb), pick(cand, s => s.trackA.gc?.allocatedApproxMb), 'MB', { noiseFloor: 100 }),
    formatRow('Reclaimed (GC)', pick(base, s => s.trackA.gc?.reclaimedMb), pick(cand, s => s.trackA.gc?.reclaimedMb), 'MB', { noiseFloor: 100 }),
    formatRow('Peak live heap', pick(base, s => s.trackA.gc?.peakLiveMb), pick(cand, s => s.trackA.gc?.peakLiveMb), 'MB', { noiseFloor: 32 }),
    formatRow('End live heap', pick(base, s => s.trackA.gc?.endLiveMb), pick(cand, s => s.trackA.gc?.endLiveMb), 'MB', { noiseFloor: 32 }),
    formatRow('GC.run live heap', pick(base, s => s.trackA.gcLiveHeapMb), pick(cand, s => s.trackA.gcLiveHeapMb), 'MB', { noiseFloor: 16 }),
    formatRow('Metaspace used', pick(base, s => s.trackA.metaspaceUsedMb), pick(cand, s => s.trackA.metaspaceUsedMb), 'MB', { noiseFloor: 8 }),
    formatRow('Loaded classes', pick(base, s => s.trackA.loadedClasses), pick(cand, s => s.trackA.loadedClasses), '', { noiseFloor: 200 }),
    formatRow('Humongous pauses', pick(base, s => s.trackA.gc?.humongousCount), pick(cand, s => s.trackA.gc?.humongousCount), '', { noiseFloor: 1 }),
    formatRow('Evacuation failures', pick(base, s => s.trackA.gc?.evacuationFailures), pick(cand, s => s.trackA.gc?.evacuationFailures), '', { noiseFloor: 1 }),
    formatRow('Atlas VRAM', pick(base, s => s.trackA.atlasVramMb), pick(cand, s => s.trackA.atlasVramMb), 'MB'),
    formatRow('TCon gen textures', pick(base, s => s.trackA.tconTexturesCount), pick(cand, s => s.trackA.tconTexturesCount), ''),
    formatRow('VF preloaded sprites', pick(base, s => s.trackA.vfPreloadedSprites), pick(cand, s => s.trackA.vfPreloadedSprites), ''),
    formatRow('CleanMix count', pick(base, s => s.trackA.cleanMixCount), pick(cand, s => s.trackA.cleanMixCount), ''),
  ].filter(Boolean)
  process.stdout.write(`${trackARows.join('\n') || '  (no overlapping Track A metrics)'}\n`)

  process.stdout.write(`\n${chalk.cyan.bold('Track B — Wall-Clock & Footprint (contention-sensitive)')}\n`)
  const trackBRows = [
    formatRow('VF total load', pick(base, s => s.trackB.vfLoadTime), pick(cand, s => s.trackB.vfLoadTime), 's', { singleRunFloor: 10 }),
    formatRow('UT total load', pick(base, s => s.trackB.utLoadTime), pick(cand, s => s.trackB.utLoadTime), 's', { singleRunFloor: 10 }),
    formatRow('FML total load', pick(base, s => s.trackB.fmlLoadTime), pick(cand, s => s.trackB.fmlLoadTime), 's', { singleRunFloor: 10 }),
    formatRow('G1GC STW total', pick(base, s => s.trackB.stwSec), pick(cand, s => s.trackB.stwSec), 's', { noiseFloor: 0.5 }),
    formatRow('CleanMix wall time', pick(base, s => s.trackB.cleanMixMaxSec), pick(cand, s => s.trackB.cleanMixMaxSec), 's', { noiseFloor: 0.5 }),
    formatRow('KernelModeTime', pick(base, s => s.trackB.kernelCpuSec), pick(cand, s => s.trackB.kernelCpuSec), 's', { noiseFloor: 5 }),
    formatRow('RSS (WorkingSet)', pick(base, s => s.trackB.rssMb), pick(cand, s => s.trackB.rssMb), 'MB', { noiseFloor: 64 }),
    formatRow('Private Commit', pick(base, s => s.trackB.privateMb), pick(cand, s => s.trackB.privateMb), 'MB', { noiseFloor: 64 }),
    formatRow('Page faults', pick(base, s => s.trackB.pageFaults), pick(cand, s => s.trackB.pageFaults), '', { noiseFloor: 50000 }),
  ].filter(Boolean)
  process.stdout.write(`${trackBRows.join('\n') || '  (no overlapping Track B metrics)'}\n`)

  const allPhases = [...new Set([...base, ...cand].flatMap(s => Object.keys(s.trackB.phases)))]
  const phaseRows = allPhases
    .map((p) => {
      const b = pick(base, s => s.trackB.phases[p])
      const c = pick(cand, s => s.trackB.phases[p])
      if (!b.length || !c.length) return null
      return { delta: Math.abs(median(c) - median(b)), line: formatRow(p, b, c, 's', { noiseFloor: 1.0 }) }
    })
    .filter((x): x is { delta: number, line: string } => x !== null && x.delta >= 0.5)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 10)
  if (phaseRows.length) {
    process.stdout.write(`\n${chalk.bold('Changed FML phases (wall-clock, |Δ| >= 0.5s):')}\n${phaseRows.map(r => r.line).join('\n')}\n`)
  }

  const allMods = [...new Set([...base, ...cand].flatMap(s => Object.keys(s.trackB.modSteps ?? {})))]
  const modRows = allMods
    .map((m) => {
      const b = pick(base, s => s.trackB.modSteps?.[m])
      const c = pick(cand, s => s.trackB.modSteps?.[m])
      if (!b.length || !c.length) return null
      return { delta: Math.abs(median(c) - median(b)), line: formatRow(m, b, c, 's', { noiseFloor: 1.0 }) }
    })
    .filter((x): x is { delta: number, line: string } => x !== null && x.delta >= 0.5)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 12)
  if (modRows.length) {
    process.stdout.write(`\n${chalk.bold('Top changed mods (wall-clock Bar Step, |Δ| >= 0.5s):')}\n${modRows.map(r => r.line).join('\n')}\n`)
  }
}

/* -------------------------------------------------------------------- jfr */

async function summarizeJfr(fileArg: string, topN: number): Promise<void> {
  const file = isAbsolute(fileArg) ? fileArg : resolve(fileArg)
  if (!existsSync(file)) throw new Error(`JFR file not found: ${file}`)
  const jfrBin = resolveJdkBin('jfr')
  const { stdout: summary } = await execa(jfrBin, ['summary', file], { timeout: 60_000 })
  process.stdout.write(`${chalk.bold('JFR Summary:')}\n${summary.split(/\r?\n/).slice(0, 28).join('\n')}\n`)

  // Use JDK 25's built-in streaming aggregator (zero large-JSON buffering).
  const views: Array<[string, string]> = [
    ['hot-methods', 'Hot Methods (CPU)'],
    ['allocation-by-site', 'Allocations by Site'],
    ['exception-by-site', 'Exceptions by Site'],
    ['file-reads-by-path', 'Slow File Reads (>=10ms threshold in profile mode)'],
  ]
  for (const [view, title] of views) {
    try {
      const { stdout } = await execa(jfrBin, ['view', '--width', '140', view, file], { timeout: 120_000 })
      const lines = stdout.trimEnd().split(/\r?\n/).slice(0, topN + 6)
      process.stdout.write(`\n${chalk.cyan.bold(title)}\n${lines.join('\n')}\n`)
    }
    catch (e) {
      process.stderr.write(chalk.yellow(`Warning: jfr view ${view} failed: ${e instanceof Error ? e.message : String(e)}\n`))
    }
  }
}

/* -------------------------------------------------------------------- cli */

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  if (!argv.length || argv.includes('-h') || argv.includes('--help')) {
    process.stdout.write(`${HELP_TEXT}\n`)
    return
  }
  const cmd = argv[0]
  const rest = argv.slice(1)

  if (cmd === 'preflight') {
    const json = rest.includes('--json')
    const abortOnContention = rest.includes('--abort-on-contention')
    const allowTainted = rest.includes('--allow-tainted')
    const pf = await runPreflightCheck()
    if (json) process.stdout.write(`${JSON.stringify(pf, null, 2)}\n`)
    else printPreflightSummary(pf)
    if (abortOnContention && !allowTainted && pf.verdict === 'TAINTED') {
      process.exitCode = 2
    }
    return
  }

  if (cmd === 'record') {
    const gcLive = rest.includes('--gc-live')
    const json = rest.includes('--json')
    const label = rest.find(a => !a.startsWith('-')) ?? 'snapshot'
    const { snapshot, filePath } = await captureSnapshot({ label, timing: 'post-boot-live', gcLive })
    if (json) process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`)
    else printSnapshotSummary(snapshot, filePath)
    return
  }

  if (cmd === 'run') {
    const label = rest[0] && !rest[0].startsWith('-') ? rest[0] : ''
    if (!label) throw new Error('Usage: pnpm mc-bench run <label> [--runs N] [--jfr] [--gc-live] [--abort-on-contention] [--allow-tainted] [-- reducer flags...]')
    let runs = 1
    let jfr = false
    let gcLive = false
    let json = false
    let abortOnContention = false
    let allowTainted = false
    const forward: string[] = []
    const REDUCER_VALUE_FLAGS = new Set(['--only', '--disable', '--enable'])
    const REDUCER_BOOL_FLAGS = new Set(['--full', '--dry', '-y', '--new', '-n', '--continue', '-c', '--force', '-f'])
    for (let i = 1; i < rest.length; i++) {
      const a = rest[i]
      if (a === '--') {
        forward.push(...rest.slice(i + 1))
        break
      }
      if (a === '--runs') runs = parsePositiveInt(rest[++i], '--runs')
      else if (a.startsWith('--runs=')) runs = parsePositiveInt(a.slice(7), '--runs')
      else if (a === '--jfr') jfr = true
      else if (a === '--gc-live') gcLive = true
      else if (a === '--json') json = true
      else if (a === '--abort-on-contention') abortOnContention = true
      else if (a === '--allow-tainted') allowTainted = true
      else if (REDUCER_VALUE_FLAGS.has(a)) {
        forward.push(a)
        while (i + 1 < rest.length && !rest[i + 1].startsWith('-')) forward.push(rest[++i])
      }
      else if (REDUCER_BOOL_FLAGS.has(a)) forward.push(a)
      else throw new Error(`Unknown option "${a}". Run \`pnpm mc-bench --help\`.`)
    }
    await runBenchmark(label, { runs, jfr, gcLive, json, abortOnContention, allowTainted, forward })
    return
  }

  if (cmd === 'compare') {
    const allowMismatch = rest.includes('--allow-mismatch')
    const includeTainted = rest.includes('--include-tainted')
    const filtered = rest.filter(a => a !== '--allow-mismatch' && a !== '--include-tainted')
    const vsIdx = filtered.indexOf('--vs')
    if (vsIdx <= 0 || vsIdx === filtered.length - 1) {
      throw new Error('Usage: pnpm mc-bench compare <baseline...> --vs <candidate...> [--allow-mismatch] [--include-tainted]')
    }
    compareSnapshots(filtered.slice(0, vsIdx), filtered.slice(vsIdx + 1), allowMismatch, includeTainted)
    return
  }

  if (cmd === 'jfr') {
    const file = rest[0] && !rest[0].startsWith('-') ? rest[0] : ''
    if (!file) throw new Error('Usage: pnpm mc-bench jfr <file.jfr> [--top N]')
    let topN = 20
    const topIdx = rest.indexOf('--top')
    if (topIdx !== -1) topN = parsePositiveInt(rest[topIdx + 1], '--top')
    const topEq = rest.find(a => a.startsWith('--top='))
    if (topEq) topN = parsePositiveInt(topEq.slice(6), '--top')
    await summarizeJfr(file, topN)
    return
  }

  throw new Error(`Unknown command "${cmd}". Run \`pnpm mc-bench --help\`.`)
}

export { classifyContention, HostMonitor, isSnapshotTainted, runPreflightCheck }

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((e: unknown) => {
    process.stderr.write(chalk.red(`✗ ${e instanceof Error ? e.message : String(e)}\n`))
    process.exitCode = 1
  })
}
