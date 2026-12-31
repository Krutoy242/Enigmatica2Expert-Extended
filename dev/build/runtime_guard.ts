/**
 * @file Guards that prevent automation (`pnpm dev`, `pnpm build`) from poisoning
 * tracked files with logs or dumps captured on a reduced, shaders/OptiFine, or
 * Flare profiling boot.
 */

import { existsSync, readFileSync } from 'node:fs'

export interface BootLogAssessment {
  isFullCleanBoot: boolean
  modCount       : number | null
  minExpected    : number
  reasons        : string[]
}

export interface CraftTweakerLogAssessment {
  isHealthy: boolean
  reasons  : string[]
}

const MIN_MOD_FRACTION = 0.8
const MIN_ITEMS_ROWS = 1000
const MIN_ITEM_NAMESPACE_FRACTION = 0.35

const BOOT_FINISH_RE = /\[VintageFix\]: Game launch took \d+(?:\.\d+)?|\[Universal Tweaks\]: The game loaded in approximately \d+(?:\.\d+)?/
const FLARE_ACTIVE_RE = /\[flare\].*(?:starting profiler|profiling|started|uploaded|uploading)|Sampler finished for stage:/i
const CT_INIT_RE = /^\[INITIALIZATION\]/m
const CT_COMPLETE_RE = /^\[(?:AVAILABLE|SERVER_STARTING|SERVER_STARTED)\]/m
const CT_ERROR_RE = /^(?:\[[^\]]+\])*\[(?:ERROR|FATAL)\]/m

/** Expected shipped mod count from `manifest.json` (`0` if unreadable). */
export function readManifestModCount(manifestPath = 'manifest.json'): number {
  try {
    const data = JSON.parse(readFileSync(manifestPath, 'utf8')) as { files?: unknown[] }
    return Array.isArray(data.files) ? data.files.length : 0
  }
  catch {
    return 0
  }
}

/**
 * Pure assessment of a `logs/debug.log` snapshot.
 * Checks mod count against `manifestCount * 0.8`, requires a boot-completion marker,
 * and rejects OptiFine or active Flare profiling boots.
 */
export function evaluateDebugLog(text: string, manifestCount: number): BootLogAssessment {
  const reasons: string[] = []
  const minExpected = manifestCount > 0 ? Math.floor(manifestCount * MIN_MOD_FRACTION) : 200

  let modCount: number | null = null
  const discovered = text.match(/Discovered mod ids:([^\r\n]+)/)
  if (discovered?.[1]) {
    modCount = discovered[1].split(',').map(s => s.trim()).filter(Boolean).length
  }
  else {
    const found = text.match(/FML has identified (\d+) mod/)
    if (found?.[1]) modCount = Number.parseInt(found[1], 10)
  }

  if (modCount === null) {
    reasons.push('could not determine loaded mod count from debug.log')
  }
  else if (modCount < minExpected) {
    reasons.push(`reduced mod count (${modCount} < ${minExpected})`)
  }

  if (!BOOT_FINISH_RE.test(text)) {
    reasons.push('boot did not finish loading (crashed or interrupted)')
  }

  if (/OptiFine_1\.12\.2|\[OptiFine\]/.test(text)) {
    reasons.push('OptiFine/shaders boot detected')
  }

  if (FLARE_ACTIVE_RE.test(text)) {
    reasons.push('active Flare profiling boot detected')
  }

  return {
    isFullCleanBoot: reasons.length === 0,
    modCount,
    minExpected,
    reasons,
  }
}

/** Assess `logs/debug.log` on disk against `manifest.json`. */
export function assessBootLog(debugLogPath = 'logs/debug.log', manifestPath = 'manifest.json'): BootLogAssessment {
  const manifestCount = readManifestModCount(manifestPath)
  const minExpected = manifestCount > 0 ? Math.floor(manifestCount * MIN_MOD_FRACTION) : 200
  if (!existsSync(debugLogPath)) {
    return {
      isFullCleanBoot: false,
      modCount       : null,
      minExpected,
      reasons        : [`${debugLogPath} not found`],
    }
  }
  const text = readFileSync(debugLogPath, 'utf8')
  return evaluateDebugLog(text, manifestCount)
}

/** Pure assessment of a `crafttweaker.log` snapshot (mirrors `dev/automation/jer.ts`). */
export function evaluateCraftTweakerLog(text: string): CraftTweakerLogAssessment {
  const reasons: string[] = []
  if (!text.trim()) {
    return { isHealthy: false, reasons: ['crafttweaker.log is empty'] }
  }
  if (!CT_INIT_RE.test(text)) {
    reasons.push('crafttweaker.log missing [INITIALIZATION] stage')
  }
  if (!CT_COMPLETE_RE.test(text)) {
    reasons.push('crafttweaker.log missing completion stage ([AVAILABLE]/[SERVER_STARTING]/[SERVER_STARTED])')
  }
  if (CT_ERROR_RE.test(text)) {
    reasons.push('crafttweaker.log contains [ERROR] or [FATAL] entries')
  }
  return { isHealthy: reasons.length === 0, reasons }
}

/** Assess `crafttweaker.log` on disk. */
export function assessCraftTweakerLog(ctLogPath = 'crafttweaker.log'): CraftTweakerLogAssessment {
  if (!existsSync(ctLogPath)) {
    return { isHealthy: false, reasons: [`${ctLogPath} not found`] }
  }
  return evaluateCraftTweakerLog(readFileSync(ctLogPath, 'utf8'))
}

/** True when a TellMe `mod-list` CSV row count is large enough to represent the full pack. */
export function isFullTellmeModList(rowCount: number, manifestPath = 'manifest.json'): boolean {
  const manifestCount = readManifestModCount(manifestPath)
  const minExpected = manifestCount > 0 ? Math.floor(manifestCount * MIN_MOD_FRACTION) : 200
  return rowCount >= minExpected
}

/** True when a TellMe `items` CSV is large and diverse enough to represent the full pack. */
export function isFullTellmeItems(
  itemsCsv: readonly { 'Registry name'?: string }[],
  manifestPath = 'manifest.json'
): boolean {
  if (itemsCsv.length < MIN_ITEMS_ROWS) return false
  const manifestCount = readManifestModCount(manifestPath)
  const minNamespaces = manifestCount > 0 ? Math.floor(manifestCount * MIN_ITEM_NAMESPACE_FRACTION) : 100
  const namespaces = new Set<string>()
  for (const row of itemsCsv) {
    const ns = row['Registry name']?.split(':')[0]
    if (ns) namespaces.add(ns)
  }
  return namespaces.size >= minNamespaces
}
