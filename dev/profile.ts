/**
 * @file Switch E2E-E between the 4 named launch profiles defined in `reducer.config.yml`.
 *
 * Usage:
 *   pnpm preset <dev|dev-perf|prod|prod-perf> [--xmx <size>] [--with <mod...>] [--without <mod...>] [--dry] [--restart] [--menu] [--detach] [--strict] [--no-bump] [--no-prism]
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import * as YAML from 'yaml'

interface ProfileConfig {
  description: string
  prismInstance: string
  relauncher: boolean
  minRamMb: number
  maxRamMb: number
  jvmArgs: string
  enable: string[]
  disable: string[]
}

const MC_DIR = resolve(import.meta.dirname, '..')
const MODS_DIR = join(MC_DIR, 'mods')
const RELAUNCHER_CFG = join(MC_DIR, 'config', 'relauncher.json')
const REDUCER_CFG = join(MC_DIR, 'reducer.config.yml')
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

  console.log(`${dry ? '[DRY] ' : ''}Switching to profile "${profileName}" (${profile.description})`)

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

  const minRamMb = Math.min(profile.minRamMb, maxRamMb)
  if (profile.relauncher) {
    // Pass explicit -Xmx in relauncher.json only when overriding (or dev-perf),
    // because cleanroom-relauncher can ignore Prism's MaxMemAlloc.
    const args = (profileName === 'dev-perf' || xmxOverrideMb !== undefined)
      ? `-Xms${maxRamMb}m -Xmx${maxRamMb}m ${profile.jvmArgs}`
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

main()
