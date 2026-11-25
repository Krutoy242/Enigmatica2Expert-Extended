/* eslint-disable antfu/no-top-level-await */
/**
 * @file Keep `server/server-setup-config.yaml` in step with the Cleanroom build
 * the client launches.
 *
 * The release script rewrites this file too, but only while cutting a release.
 * Bumping `config/relauncher.json` on any other day used to leave the dedicated
 * server pinned to the previous loader until the next `pnpm build` — running the
 * same sync from `pnpm dev` closes that window.
 *
 * @author Krutoy242
 * @link https://github.com/Krutoy242
 */

import { readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'

import { consola } from 'consola'

import { formatError, isDirectRun, MODPACK_URL_PLACEHOLDER, releaseModpackUrl } from '../build/build_utils.js'

export const SERVER_SETUP_CONFIG = 'server/server-setup-config.yaml'
export const RELAUNCHER_CONFIG = 'config/relauncher.json'

/** Cleanroom tags its releases `<ver>` and names the assets `cleanroom-<ver>[-installer].jar`. */
const CLEANROOM_RELEASES = 'https://github.com/CleanroomMC/Cleanroom/releases/download'

export interface ScalarPatch {
  key    : string
  value  : string
  /** Leave the value alone unless it already is the kind of value we are about to write. */
  expect?: string
}

/** Matches one `key: value` line of a YAML mapping. Groups: the `key:` prefix, the value, an optional CR. */
function yamlScalar(key: string): RegExp {
  return new RegExp(String.raw`^([ \t]*${key}[ \t]*:[ \t]*)([^\r\n]*)(\r?)$`, 'm')
}

export interface PatchResult {
  /** `key: value` lines that are different now. */
  changed : string[]
  /** Keys that were skipped, with the reason. */
  warnings: string[]
}

/**
 * Rewrite scalar keys of the dedicated-server setup config.
 *
 * One read-modify-write for the whole file: two `replaceInFile` calls on the same
 * path run concurrently would lose one of the two edits.
 */
export async function patchServerSetupConfig(
  patches: ScalarPatch[],
  filePath: string = SERVER_SETUP_CONFIG
): Promise<PatchResult> {
  const source = await readFile(filePath, 'utf8')
  const result: PatchResult = { changed: [], warnings: [] }

  let patched = source
  for (const { key, value, expect } of patches) {
    const re = yamlScalar(key)
    const match = re.exec(patched)

    if (!match) {
      result.warnings.push(`"${key}:" not found in ${filePath} — left untouched.`)
      continue
    }
    if (expect && !match[2].toLowerCase().includes(expect)) {
      result.warnings.push(`"${key}: ${match[2].trim()}" in ${filePath} is not a ${expect} value — left untouched.`)
      continue
    }
    if (match[2] === value) continue

    result.changed.push(`${key}: ${match[2].trim()} → ${value}`)
    patched = patched.replace(re, (_full, prefix: string, _old: string, cr: string) => `${prefix}${value}${cr}`)
  }

  if (patched !== source) await writeFile(filePath, patched)
  return result
}

/**
 * Cleanroom build the client launches with.
 *
 * `config/relauncher.json` is the single source of truth: if the server installs
 * a different build, everyone joins a server running another loader version.
 */
export function readCleanroomVersion(filePath: string = RELAUNCHER_CONFIG): string {
  let relauncher: { selectedVersion?: unknown }
  try {
    relauncher = JSON.parse(readFileSync(filePath, 'utf8')) as { selectedVersion?: unknown }
  }
  catch (error) {
    throw new Error(`Cannot read the Cleanroom version from "${filePath}": ${formatError(error)}`)
  }

  const version = relauncher.selectedVersion
  if (typeof version !== 'string' || !version.trim()) {
    throw new Error(`"selectedVersion" is missing or not a string in ${filePath}.\n`
      + '  The server setup config takes its Cleanroom version from there.')
  }
  return version.trim()
}

/**
 * Everything in the setup config that names the loader build.
 *
 * `startCommand` needs no entry — it refers to the jar through `{{@startFile@}}`,
 * which ServerStarter substitutes at launch.
 */
export function cleanroomPatches(relauncherPath: string = RELAUNCHER_CONFIG): ScalarPatch[] {
  const cleanroom = readCleanroomVersion(relauncherPath)
  return [
    {
      key   : 'installerUrl',
      value : `'${CLEANROOM_RELEASES}/${cleanroom}/cleanroom-${cleanroom}-installer.jar'`,
      expect: 'cleanroom',
    },
    {
      // The jar the installer above produces — a stale name here starts nothing.
      key   : 'startFile',
      value : `cleanroom-${cleanroom}.jar`,
      expect: 'cleanroom',
    },
  ]
}

/** Stamp `modpackUrl` and Cleanroom loader fields into a staged setup config and verify the result. */
export async function stampServerSetupConfigFile(
  filePath: string,
  version: string,
  relauncherPath: string = RELAUNCHER_CONFIG
): Promise<string> {
  const expectedUrl = releaseModpackUrl(version)
  const { warnings } = await patchServerSetupConfig([
    { key: 'modpackUrl', value: expectedUrl },
    ...cleanroomPatches(relauncherPath),
  ], filePath)

  if (warnings.length) {
    throw new Error(`Failed to stamp ${filePath}:\n  ${warnings.join('\n  ')}`)
  }

  const raw = await readFile(filePath, 'utf8')
  if (raw.includes(MODPACK_URL_PLACEHOLDER)) {
    throw new Error(`Unresolved ${MODPACK_URL_PLACEHOLDER} placeholder remains in ${filePath}.`)
  }
  const match = raw.match(/^[ \t]*modpackUrl[ \t]*:[ \t]*([^\r\n]*)/m)
  if (match?.[1].trim() !== expectedUrl) {
    throw new Error(`Verification failed for ${filePath}: expected modpackUrl "${expectedUrl}", got "${match?.[1].trim() ?? '<missing>'}".`)
  }
  return raw
}

// Launch file
if (isDirectRun(import.meta.url)) {
  const { changed, warnings } = await patchServerSetupConfig(cleanroomPatches())

  for (const warning of warnings) consola.warn(warning)
  if (changed.length) consola.success(`${SERVER_SETUP_CONFIG} synced to Cleanroom ${readCleanroomVersion()}:\n  ${changed.join('\n  ')}`)
  else consola.info(`${SERVER_SETUP_CONFIG} already on Cleanroom ${readCleanroomVersion()}`)

  if (warnings.length) process.exit(1)
}
