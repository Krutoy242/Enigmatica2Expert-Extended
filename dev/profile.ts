/**
 * @file Switch E2E-E between the 5 named launch profiles defined in `reducer.config.yml`.
 *
 * Usage:
 *   pnpm preset <dev|dev-perf|prod|prod-perf|shaders> [--xmx <size>] [--with <mod...>] [--without <mod...>] [--dry] [--restart] [--menu] [--detach] [--strict] [--no-bump] [--no-prism]
 */

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import * as YAML from 'yaml'

export interface ShaderConfig {
  family: string
  migrateSettings?: boolean
}

export interface ProfileConfig {
  description: string
  prismInstance: string
  relauncher: boolean
  minRamMb: number
  maxRamMb: number
  jvmArgs: string
  enable: string[]
  disable: string[]
  options?: Record<string, string>
  optionsOf?: Record<string, string>
  shader?: ShaderConfig
}

export interface OptionsState {
  options: Record<string, string | null>
  optionsOf: Record<string, string | null>
}

const MC_DIR = resolve(import.meta.dirname, '..')
const MODS_DIR = join(MC_DIR, 'mods')
const RELAUNCHER_CFG = join(MC_DIR, 'config', 'relauncher.json')
const REDUCER_CFG = join(MC_DIR, 'reducer.config.yml')
const SHADERPACKS_DIR = join(MC_DIR, 'shaderpacks')
const OPTIONS_FILE = join(MC_DIR, 'options.txt')
const OPTIONS_OF_FILE = join(MC_DIR, 'optionsof.txt')
const OPTIONS_SHADERS_FILE = join(MC_DIR, 'optionsshaders.txt')
const OPTIONS_STATE_FILE = join(MC_DIR, '.cache', 'profile-options-state.json')
const LEGACY_OPTIONS_STATE_FILE = join(MC_DIR, 'logs', '.profile-options-state.json')
const SKIP_PRELAUNCH_FILE = join(MC_DIR, 'logs', '.skip-prelaunch')
const PRISM_INSTANCES_DIR = process.env.E2EE_PRISM_INSTANCES_DIR ?? 'E:/mc/packs'

interface ModEntry {
  baseName: string
  file: string
  enabled: boolean
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  }
  catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function shouldSkipPrelaunch(): boolean {
  if (
    !process.argv.includes('--no-prism')
    || process.argv.includes('--dry')
    || process.argv.includes('-y')
    || process.argv.includes('--help')
    || process.argv.includes('-h')
    || !existsSync(SKIP_PRELAUNCH_FILE)
  ) {
    return false
  }
  try {
    const data = JSON.parse(readFileSync(SKIP_PRELAUNCH_FILE, 'utf8')) as {
      pid?: number
      expiresAt?: number
      once?: boolean
    }
    const validTime = typeof data.expiresAt === 'number' && Date.now() < data.expiresAt
    const validPid = data.once
      ? (data.pid === undefined || (typeof data.pid === 'number' && isPidAlive(data.pid)))
      : (typeof data.pid === 'number' && isPidAlive(data.pid))
    if (validTime && validPid) {
      if (data.once) {
        try {
          unlinkSync(SKIP_PRELAUNCH_FILE)
        }
        catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false
        }
      }
      return true
    }
  }
  catch { /* stale or malformed sentinel */ }
  try {
    unlinkSync(SKIP_PRELAUNCH_FILE)
  }
  catch { /* ignore */ }
  return false
}

function parseRamMb(raw: string): number {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*([gm])?$/i)
  if (!m) throw new Error(`Invalid --xmx value "${raw}" (use e.g. 2G, 4G, 3584M, 5120m)`)
  const n = Number.parseFloat(m[1])
  const unit = (m[2] ?? 'm').toLowerCase()
  return Math.round(unit === 'g' ? n * 1024 : n)
}

function loadProfiles(): Record<string, ProfileConfig> {
  const doc = YAML.parse(readFileSync(REDUCER_CFG, 'utf8')) as { profiles?: Record<string, ProfileConfig> }
  if (!doc?.profiles) throw new Error(`No "profiles:" section found in ${REDUCER_CFG}`)
  return doc.profiles
}

function listModJars(): ModEntry[] {
  return readdirSync(MODS_DIR)
    .filter(name => /\.jar(?:\.disabled)?$/i.test(name))
    .map(file => ({
      baseName: file.replace(/\.disabled$/i, ''),
      file,
      enabled: file.toLowerCase().endsWith('.jar'),
    }))
}

function setIniKey(content: string, key: string, value: string): string {
  const re = new RegExp(`^${key}=.*$`, 'm')
  const line = `${key}=${value}`
  if (re.test(content)) return content.replace(re, line)
  const sep = content.includes('\r\n') ? '\r\n' : '\n'
  if (/^\[General\]/m.test(content)) {
    return content.replace(/^\[General\]/m, `[General]${sep}${line}`)
  }
  return `${line}${sep}${content}`
}

function updatePrismInstance(instanceId: string, opts: {
  minRamMb: number
  maxRamMb: number
  jvmArgs?: string
  overrideJavaArgs?: boolean
  bumpLastLaunch: boolean
  dry: boolean
}): string {
  const cfgPath = join(PRISM_INSTANCES_DIR, instanceId, 'instance.cfg')
  if (!existsSync(cfgPath)) {
    throw new Error(`PrismLauncher instance config not found: ${cfgPath}`)
  }
  let text = readFileSync(cfgPath, 'utf8')
  text = setIniKey(text, 'OverrideMemory', 'true')
  text = setIniKey(text, 'MinMemAlloc', String(opts.minRamMb))
  text = setIniKey(text, 'MaxMemAlloc', String(opts.maxRamMb))
  if (opts.overrideJavaArgs !== undefined) {
    text = setIniKey(text, 'OverrideJavaArgs', String(opts.overrideJavaArgs))
  }
  if (opts.jvmArgs !== undefined) {
    text = setIniKey(text, 'JvmArgs', `"${opts.jvmArgs}"`)
  }
  if (opts.bumpLastLaunch) {
    text = setIniKey(text, 'lastLaunchTime', String(Date.now()))
  }
  if (!opts.dry) writeFileSync(cfgPath, text, 'utf8')
  return cfgPath
}

function updateRelauncher(jvmArgs: string, dry: boolean): void {
  const raw = readFileSync(RELAUNCHER_CFG, 'utf8')
  const cfg = JSON.parse(raw) as Record<string, unknown>
  if (cfg.args !== jvmArgs) {
    cfg.args = jvmArgs
    if (!dry) writeFileSync(RELAUNCHER_CFG, JSON.stringify(cfg, null, 2), 'utf8')
  }
}

function updateLoliasmRemapper(enabled: boolean, dry: boolean): void {
  const loliasmPath = join(MC_DIR, 'config', 'loliasm.cfg')
  if (!existsSync(loliasmPath)) return
  const text = readFileSync(loliasmPath, 'utf8')
  const target = `B:optimizeFMLRemapper=${enabled}`
  const next = text.replace(/B:optimizeFMLRemapper=(?:true|false)/, target)
  if (next !== text && !dry) writeFileSync(loliasmPath, next, 'utf8')
}

function updateOcclusionCullingThreshold(threshold: number, dry: boolean): boolean {
  const utPath = join(MC_DIR, 'config', 'Universal Tweaks - Bugfixes.cfg')
  if (!existsSync(utPath)) return false
  const text = readFileSync(utPath, 'utf8')
  const re = /I:"Occlusion Culling Threshold"=-?\d+/
  if (!re.test(text)) return false
  const target = `I:"Occlusion Culling Threshold"=${threshold}`
  const next = text.replace(re, target)
  if (next !== text && !dry) writeFileSync(utPath, next, 'utf8')
  return true
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function compareVersionParts(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0
    const bv = b[i] ?? 0
    if (av !== bv) return av - bv
  }
  return 0
}

export function parseShaderVersion(name: string, family: string, mode: 'zip' | 'dir' | 'any' = 'any'): number[] | null {
  const lower = name.toLowerCase()
  if (lower.endsWith('.txt') || /\.(?:bak|old|disabled|tmp)$/i.test(lower)) return null
  const isZip = lower.endsWith('.zip')
  if (mode === 'zip' && !isZip) return null
  if (mode === 'dir' && isZip) return null
  const stem = isZip ? name.slice(0, -4) : name
  if (/\.zip(?:\.|$)/i.test(stem)) return null
  const re = new RegExp(`^${escapeRegExp(family)}[\\s_-]?v?(\\d+(?:\\.\\d+)*)(?:[a-z\\s_.-].*)?$`, 'i')
  const m = stem.match(re)
  if (!m) return null
  return m[1].split('.').map(n => Number.parseInt(n, 10))
}

export function parseShaderSettingsVersion(name: string, family: string): number[] | null {
  if (!name.toLowerCase().endsWith('.txt')) return null
  return parseShaderVersion(name.slice(0, -4), family)
}

export function findLatestShaderPack(shaderpacksDir: string, family: string): string {
  if (!existsSync(shaderpacksDir)) {
    throw new Error(`Shaderpacks directory not found: ${shaderpacksDir}`)
  }
  const candidates: Array<{ name: string, parts: number[], isZip: boolean }> = []
  for (const entry of readdirSync(shaderpacksDir, { withFileTypes: true })) {
    const isZip = entry.isFile() && entry.name.toLowerCase().endsWith('.zip')
    const isDir = entry.isDirectory()
    if (!isZip && !isDir) continue
    const parts = parseShaderVersion(entry.name, family, isZip ? 'zip' : 'dir')
    if (!parts) continue
    candidates.push({ name: entry.name, parts, isZip })
  }
  if (candidates.length === 0) {
    throw new Error(`No shader pack matching family "${family}" found in ${shaderpacksDir}`)
  }
  candidates.sort((a, b) => {
    const cmp = compareVersionParts(b.parts, a.parts)
    if (cmp !== 0) return cmp
    const aStem = a.name.replace(/\.zip$/i, '')
    const bStem = b.name.replace(/\.zip$/i, '')
    const stemCmp = bStem.localeCompare(aStem, undefined, { numeric: true, sensitivity: 'base' })
    if (stemCmp !== 0) return stemCmp
    if (a.isZip !== b.isZip) return a.isZip ? 1 : -1
    return b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' })
  })
  return candidates[0].name
}

export function migrateShaderSettings(
  shaderpacksDir: string,
  family: string,
  targetPackName: string,
  dry: boolean,
): { migrated: boolean, status: 'migrated' | 'kept' | 'none', source: string | null, target: string } {
  const targetName = `${targetPackName}.txt`
  const targetPath = join(shaderpacksDir, targetName)
  if (existsSync(targetPath) && readFileSync(targetPath, 'utf8').trim().length > 0) {
    return { migrated: false, status: 'kept', source: null, target: targetName }
  }
  const candidates: Array<{ name: string, parts: number[] }> = []
  for (const entry of readdirSync(shaderpacksDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name === targetName) continue
    const parts = parseShaderSettingsVersion(entry.name, family)
    if (!parts) continue
    const content = readFileSync(join(shaderpacksDir, entry.name), 'utf8')
    if (content.trim().length === 0) continue
    candidates.push({ name: entry.name, parts })
  }
  if (candidates.length === 0) {
    return { migrated: false, status: 'none', source: null, target: targetName }
  }
  candidates.sort((a, b) => {
    const cmp = compareVersionParts(b.parts, a.parts)
    if (cmp !== 0) return cmp
    const aStem = a.name.replace(/(?:\.zip)?\.txt$/i, '')
    const bStem = b.name.replace(/(?:\.zip)?\.txt$/i, '')
    return bStem.localeCompare(aStem, undefined, { numeric: true, sensitivity: 'base' })
  })
  const sourceName = candidates[0].name
  if (!dry) {
    copyFileSync(join(shaderpacksDir, sourceName), targetPath)
  }
  return { migrated: true, status: 'migrated', source: sourceName, target: targetName }
}

export function setKvOption(content: string, key: string, value: string | null, separator: ':' | '='): { text: string, previousValue: string | null } {
  const sep = content.includes('\r\n') ? '\r\n' : '\n'
  const re = new RegExp(`^${escapeRegExp(key)}${escapeRegExp(separator)}(.*)$`, 'm')
  const match = content.match(re)
  const previousValue = match ? match[1] : null
  if (value === null) {
    if (!match) return { text: content, previousValue }
    const lineRe = new RegExp(`^${escapeRegExp(key)}${escapeRegExp(separator)}.*(?:\\r?\\n|$)`, 'm')
    return { text: content.replace(lineRe, ''), previousValue }
  }
  const line = `${key}${separator}${value}`
  if (match) {
    return { text: content.replace(re, () => line), previousValue }
  }
  const trailing = content.length > 0 && !content.endsWith('\n') ? sep : ''
  return { text: `${content}${trailing}${line}${sep}`, previousValue }
}

export function applyReversibleKvOptions(
  content: string,
  desired: Record<string, string> | undefined,
  saved: Record<string, string | null>,
  separator: ':' | '=',
): { text: string, saved: Record<string, string | null>, changedKeys: string[] } {
  let text = content
  const nextSaved: Record<string, string | null> = { ...saved }
  const changedKeys: string[] = []
  const desiredMap = desired ?? {}

  for (const [key, originalValue] of Object.entries(saved)) {
    if (key in desiredMap) continue
    const res = setKvOption(text, key, originalValue, separator)
    if (res.text !== text) {
      text = res.text
      changedKeys.push(key)
    }
    delete nextSaved[key]
  }

  for (const [key, value] of Object.entries(desiredMap)) {
    if (!(key in nextSaved)) {
      const re = new RegExp(`^${escapeRegExp(key)}${escapeRegExp(separator)}(.*)$`, 'm')
      const m = text.match(re)
      nextSaved[key] = m ? m[1] : null
    }
    const res = setKvOption(text, key, value, separator)
    if (res.text !== text) {
      text = res.text
      changedKeys.push(key)
    }
  }

  return { text, saved: nextSaved, changedKeys }
}

export function revertProfileOptions(
  content: string,
  saved: Record<string, string | null>,
  separator: ':' | '=',
): string {
  let text = content
  for (const [key, originalValue] of Object.entries(saved)) {
    text = setKvOption(text, key, originalValue, separator).text
  }
  return text
}

export function loadOptionsState(): OptionsState {
  const statePath = existsSync(OPTIONS_STATE_FILE)
    ? OPTIONS_STATE_FILE
    : (existsSync(LEGACY_OPTIONS_STATE_FILE) ? LEGACY_OPTIONS_STATE_FILE : null)
  if (!statePath) return { options: {}, optionsOf: {} }
  try {
    const raw = JSON.parse(readFileSync(statePath, 'utf8')) as Partial<OptionsState>
    return {
      options: raw.options && typeof raw.options === 'object' ? raw.options : {},
      optionsOf: raw.optionsOf && typeof raw.optionsOf === 'object' ? raw.optionsOf : {},
    }
  }
  catch {
    return { options: {}, optionsOf: {} }
  }
}

function saveOptionsState(state: OptionsState, dry: boolean): void {
  if (dry) return
  const hasEntries = Object.keys(state.options).length > 0 || Object.keys(state.optionsOf).length > 0
  if (!hasEntries) {
    if (existsSync(OPTIONS_STATE_FILE)) unlinkSync(OPTIONS_STATE_FILE)
    if (existsSync(LEGACY_OPTIONS_STATE_FILE)) unlinkSync(LEGACY_OPTIONS_STATE_FILE)
    return
  }
  mkdirSync(dirname(OPTIONS_STATE_FILE), { recursive: true })
  writeFileSync(OPTIONS_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  if (existsSync(LEGACY_OPTIONS_STATE_FILE)) unlinkSync(LEGACY_OPTIONS_STATE_FILE)
}

function applyProfileOptions(profile: ProfileConfig, dry: boolean, resolvedShaderPack?: string): void {
  const state = loadOptionsState()
  const nextState: OptionsState = { options: { ...state.options }, optionsOf: { ...state.optionsOf } }

  if (existsSync(OPTIONS_FILE) || profile.options || Object.keys(state.options).length > 0) {
    const current = existsSync(OPTIONS_FILE) ? readFileSync(OPTIONS_FILE, 'utf8') : ''
    if (!profile.options?.renderDistance && !('renderDistance' in state.options)) {
      const rdMatch = current.match(/^renderDistance:(\d+)$/m)
      if (rdMatch && Number.parseInt(rdMatch[1], 10) > 32) {
        process.stderr.write(`warn: options.txt has renderDistance:${rdMatch[1]} with no saved override state; lower it manually if launching a low-RAM profile\n`)
      }
    }
    const res = applyReversibleKvOptions(current, profile.options, state.options, ':')
    nextState.options = res.saved
    if (res.text !== current) {
      if (!dry) writeFileSync(OPTIONS_FILE, res.text, 'utf8')
      console.log(`  options.txt: ${res.changedKeys.join(', ')}`)
    }
  }

  if (existsSync(OPTIONS_OF_FILE) || profile.optionsOf || Object.keys(state.optionsOf).length > 0) {
    const current = existsSync(OPTIONS_OF_FILE) ? readFileSync(OPTIONS_OF_FILE, 'utf8') : ''
    const res = applyReversibleKvOptions(current, profile.optionsOf, state.optionsOf, ':')
    nextState.optionsOf = res.saved
    if (res.text !== current) {
      if (!dry) writeFileSync(OPTIONS_OF_FILE, res.text, 'utf8')
      console.log(`  optionsof.txt: ${res.changedKeys.length} key(s) updated (${res.changedKeys.join(', ')})`)
    }
  }

  saveOptionsState(nextState, dry)

  if (profile.shader) {
    const latest = resolvedShaderPack ?? findLatestShaderPack(SHADERPACKS_DIR, profile.shader.family)
    if (profile.shader.migrateSettings) {
      const mig = migrateShaderSettings(SHADERPACKS_DIR, profile.shader.family, latest, dry)
      if (mig.status === 'migrated') {
        console.log(`  Shader settings migrated: ${mig.source} -> ${mig.target}`)
      }
      else if (mig.status === 'kept') {
        console.log(`  Shader settings kept: ${mig.target}`)
      }
      else {
        console.log(`  Shader settings: none found (shader defaults will apply for ${mig.target})`)
      }
    }
    const currentShaders = existsSync(OPTIONS_SHADERS_FILE) ? readFileSync(OPTIONS_SHADERS_FILE, 'utf8') : ''
    const updatedShaders = setKvOption(currentShaders, 'shaderPack', latest, '=').text
    if (updatedShaders !== currentShaders) {
      if (!dry) writeFileSync(OPTIONS_SHADERS_FILE, updatedShaders, 'utf8')
    }
    console.log(`  Shader pack: ${latest}`)
  }
}

function updateSplashEnabled(enabled: boolean, dry: boolean): void {
  const splashPath = join(MC_DIR, 'config', 'splash.properties')
  if (!existsSync(splashPath)) return
  const text = readFileSync(splashPath, 'utf8')
  const target = `enabled=${enabled}`
  const next = text.replace(/^enabled=(?:true|false)/m, target)
  if (next !== text && !dry) writeFileSync(splashPath, next, 'utf8')
}

function printUsage(profiles: Record<string, ProfileConfig>): void {
  console.log('Usage: pnpm preset <name> [options]')
  console.log('\nProfiles:')
  for (const [name, p] of Object.entries(profiles)) {
    console.log(`  ${name.padEnd(10)} ${p.description}`)
  }
  console.log('\nOptions:')
  console.log('  --xmx <size>      Override max heap (e.g. 2G, 4G, 5G, 3584M)')
  console.log('  --with <mod>      Temporarily also enable matching jar (repeatable)')
  console.log('  --without <mod>   Temporarily also disable matching jar (repeatable)')
  console.log('  --dry             Print planned changes without writing files')
  console.log('  --restart         Launch via `pnpm reducer restart` after switching')
  console.log('  --menu            Pass --menu to `reducer restart`')
  console.log('  --detach          Pass --detach to `reducer restart`')
  console.log('  --strict          Pass --strict to `reducer restart`')
  console.log('  --no-bump         Do not bump PrismLauncher lastLaunchTime')
  console.log('  --no-prism        Skip updating PrismLauncher instance.cfg (for PreLaunchCommand)')
}

function main(): void {
  if (shouldSkipPrelaunch()) {
    console.log('Skipping PreLaunchCommand profile sync (logs/.skip-prelaunch)')
    return
  }

  const profiles = loadProfiles()
  const argv = process.argv.slice(2)
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
    printUsage(profiles)
    process.exit(argv.length === 0 ? 1 : 0)
  }

  const profileName = argv[0]
  const profile = profiles[profileName]
  if (!profile) {
    console.error(`Unknown profile "${profileName}". Available: ${Object.keys(profiles).join(', ')}`)
    process.exit(1)
  }

  let xmxOverrideMb: number | undefined
  const extraEnable: string[] = []
  const extraDisable: string[] = []
  let dry = false
  let restart = false
  let menu = false
  let detach = false
  let strict = false
  let bump = true
  let noPrism = false

  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--xmx' && argv[i + 1]) xmxOverrideMb = parseRamMb(argv[++i])
    else if (a === '--with' && argv[i + 1]) extraEnable.push(argv[++i])
    else if (a === '--without' && argv[i + 1]) extraDisable.push(argv[++i])
    else if (a === '--dry' || a === '-y') dry = true
    else if (a === '--restart') restart = true
    else if (a === '--menu' || a === '-M') menu = true
    else if (a === '--detach' || a === '-D') detach = true
    else if (a === '--strict' || a === '-s') strict = true
    else if (a === '--no-bump') bump = false
    else if (a === '--no-prism') noPrism = true
    else throw new Error(`Unknown option: ${a}`)
  }

  const maxRamMb = xmxOverrideMb ?? profile.maxRamMb
  const mods = listModJars()
  const matchMods = (pattern: string): ModEntry[] => {
    const needle = pattern.toLowerCase()
    return mods.filter(m => m.baseName.toLowerCase().includes(needle))
  }

  // Precedence: extraDisable > extraEnable > profile.enable > profile.disable.
  const targetState = new Map<string, boolean>()
  const applyPatterns = (patterns: string[], enabled: boolean): void => {
    for (const pattern of patterns) {
      const matches = matchMods(pattern)
      if (matches.length === 0) {
        process.stderr.write(`warn: no jar in mods/ matches "${pattern}"\n`)
        continue
      }
      for (const m of matches) {
        targetState.set(m.baseName, enabled)
      }
    }
  }

  applyPatterns(profile.disable, false)
  applyPatterns(profile.enable, true)
  applyPatterns(extraEnable, true)
  applyPatterns(extraDisable, false)

  // Pre-validate external preconditions before stopping MC or mutating any files.
  const resolvedShaderPack = profile.shader
    ? findLatestShaderPack(SHADERPACKS_DIR, profile.shader.family)
    : undefined
  if (!noPrism) {
    const prismCfgPath = join(PRISM_INSTANCES_DIR, profile.prismInstance, 'instance.cfg')
    if (!existsSync(prismCfgPath)) {
      throw new Error(`PrismLauncher instance config not found: ${prismCfgPath}`)
    }
  }

  console.log(`${dry ? '[DRY] ' : ''}Switching to profile "${profileName}" (${profile.description})`)

  if (restart && !dry) {
    // Stop any running client before renaming locked jars on Windows.
    const killRes = spawnSync('pnpm', ['reducer', 'kill'], { stdio: 'inherit', shell: true })
    if (killRes.error) throw killRes.error
    if (killRes.status !== 0 && killRes.status !== null) {
      process.stderr.write(`warn: "pnpm reducer kill" exited with status ${killRes.status}; proceeding anyway\n`)
    }
  }

  const changes: string[] = []
  for (const m of mods) {
    const effectiveTarget = targetState.get(m.baseName)
    if (effectiveTarget === undefined || m.enabled === effectiveTarget) continue
    const next = effectiveTarget ? m.baseName : `${m.baseName}.disabled`
    if (!dry) renameSync(join(MODS_DIR, m.file), join(MODS_DIR, next))
    changes.push(`${effectiveTarget ? '+' : '-'} ${next}`)
  }
  console.log(`  Mods changed: ${changes.length ? changes.join(', ') : '(already matching)'}`)

  const isEffectivelyEnabled = (needle: string): boolean =>
    matchMods(needle).some(m => targetState.get(m.baseName) ?? m.enabled)

  // CustomLoadingScreen hooks Forge's SplashProgress thread; splash enabled=false
  // stops CLS from rendering (timings NBT never updates). Keep enabled=false in
  // dev (no CLS) and enabled=true whenever CLS is enabled.
  const clsEnabled = isEffectivelyEnabled('customloadingscreen')
  updateSplashEnabled(clsEnabled, dry)
  console.log(`  Splash screen enabled: ${clsEnabled} (${clsEnabled ? 'required for CustomLoadingScreen' : 'disabled for dev speed'})`)

  // Baritone's `baritone.dk` shadows BlockPos's static `field_177990_b` with an
  // instance field `b:I`; LoliASM's optimizeFMLRemapper breaks that disambiguation.
  const baritoneEnabled = isEffectivelyEnabled('baritone')
  updateLoliasmRemapper(!baritoneEnabled, dry)
  console.log(`  LoliASM optimizeFMLRemapper: ${!baritoneEnabled} (${baritoneEnabled ? 'disabled for baritone' : 'enabled'})`)

  // Disable vanilla/OptiFine VisGraph occlusion culling only in `shaders` to prevent chunk holes;
  // git clean filter keeps 256 in the repo for all other profiles and releases.
  const occlusionThreshold = profileName === 'shaders' ? 4097 : 256
  const occlusionUpdated = updateOcclusionCullingThreshold(occlusionThreshold, dry)
  if (occlusionUpdated) {
    console.log(`  UT Occlusion Culling Threshold: ${occlusionThreshold} (${profileName === 'shaders' ? 'disabled for shaders' : 'default'})`)
  }
  else {
    process.stderr.write('warn: UT "Occlusion Culling Threshold" entry not found in config/Universal Tweaks - Bugfixes.cfg\n')
  }

  const minRamMb = Math.min(profile.minRamMb, maxRamMb)
  applyProfileOptions(profile, dry, resolvedShaderPack)
  if (profile.relauncher) {
    // Pass explicit -Xmx in relauncher.json only when overriding (or dev-perf),
    // because cleanroom-relauncher can ignore Prism's MaxMemAlloc.
    const args = (profileName === 'dev-perf' || xmxOverrideMb !== undefined)
      ? `-Xms${minRamMb}m -Xmx${maxRamMb}m ${profile.jvmArgs}`
      : profile.jvmArgs
    updateRelauncher(args, dry)
    if (!noPrism) {
      const cfgPath = updatePrismInstance(profile.prismInstance, {
        minRamMb,
        maxRamMb,
        overrideJavaArgs: false,
        bumpLastLaunch: bump,
        dry,
      })
      console.log(`  Prism: ${profile.prismInstance} (MaxMemAlloc=${maxRamMb}M, relauncher=on) -> ${resolve(cfgPath)}`)
    }
    console.log(`  Relauncher args: ${args}`)
  }
  else {
    if (!noPrism) {
      const cfgPath = updatePrismInstance(profile.prismInstance, {
        minRamMb,
        maxRamMb,
        jvmArgs: profile.jvmArgs,
        overrideJavaArgs: true,
        bumpLastLaunch: bump,
        dry,
      })
      console.log(`  Prism: ${profile.prismInstance} (MaxMemAlloc=${maxRamMb}M, direct Cleanroom) -> ${resolve(cfgPath)}`)
    }
    console.log(`  JVM args: ${profile.jvmArgs}`)
  }

  if (restart && !dry) {
    // Prevent PrismLauncher's PreLaunchCommand from overwriting --xmx / --with / --without
    mkdirSync(join(MC_DIR, 'logs'), { recursive: true })
    writeFileSync(SKIP_PRELAUNCH_FILE, JSON.stringify({
      ...(detach ? {} : { pid: process.pid }),
      expiresAt: Date.now() + 120_000,
      once: true,
    }), 'utf8')
    const reducerArgs = ['reducer', 'restart']
    if (menu) reducerArgs.push('--menu')
    if (detach) reducerArgs.push('--detach')
    if (strict) reducerArgs.push('--strict')
    let exitCode = 1
    try {
      const res = spawnSync('pnpm', reducerArgs, { stdio: 'inherit', shell: true })
      if (res.error) throw res.error
      exitCode = res.status ?? 1
    }
    finally {
      if (!detach || exitCode !== 0) {
        try {
          unlinkSync(SKIP_PRELAUNCH_FILE)
        }
        catch { /* already consumed by PreLaunchCommand */ }
      }
    }
    process.exit(exitCode)
  }
}

const isMain = (import.meta as { main?: boolean }).main
  ?? (Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)

if (isMain) {
  main()
}
