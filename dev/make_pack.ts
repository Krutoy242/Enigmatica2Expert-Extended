/**
 * @file Make necessary preparations to turn dev version of pack
 * into distributable one.
 * Actually its:
 *  1. Clear temporary folders and files from previous script lunch
 *  2. Creating and replacing .zip files of latest tag
 *  3. Replacing files in dedicated server folder
 *
 * @author Krutoy242
 * @link https://github.com/Krutoy242
 */

/* eslint-disable ts/promise-function-async */

import type { Commit, ParserStreamOptions } from 'conventional-commits-parser'
import type { ProcessPromise } from 'zx'

import type { Minecraftinstance } from '../mc-tools/packages/curseforge/src/minecraftinstance.js'
import type { RemoveFilesResult } from './build/build_utils.js'

import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import process from 'node:process'

import * as p from '@clack/prompts'
import { ConventionalGitClient } from '@conventional-changelog/git-client'
import ignore from 'ignore'
import { resolve } from 'pathe'
import { $, fs, glob, retry } from 'zx'

import { RELAUNCHER_CONFIG, SERVER_SETUP_CONFIG, stampServerSetupConfigFile } from './automation/server_config.js'
import { BUILD_TMP, commitAmend, confirm, DIST_DIR, formatError, formatRemoveResult, getIgnoredFiles, isDirectRun, MODPACK_URL_PLACEHOLDER, removeFiles, REPO, runAllLabeled, SEMVER_RE, SERVER_TMP, showStacks, VERSION_TXT } from './build/build_utils.js'
import { DEVONLY_IGNORE, loadReleaseSnapshots, manifestMismatches, MCINSTANCE, readDevonlyIgnore, releaseAddons, unignoredMods } from './build/devonly.js'
import { manageSFTP } from './build/sftp.js'
import { applyFilter } from './hooks/git-filter-process.mjs'
import { generateChangelog } from './tools/changelog/changelog.js'
import { ICON_CLI, iconifyFile } from './tools/mc-icons.mjs'

const { existsSync } = fs

// stdin is `ignore`d: these commands never read from us, and a child holding the
// console input handle eats the keystrokes of the next prompt.
const $$ = $({ stdio: ['ignore', 'inherit', 'inherit'], verbose: true })

// For children that do need a real stdin — the mc-icons picker renders with
// Ink, which requires a raw-mode-capable input stream.
const $tty = $({ stdio: 'inherit', verbose: true })

// For children that must not touch the console at all. MSYS `git push` leaves
// the Windows console with ENABLE_PROCESSED_OUTPUT and VT processing cleared,
// which turns every later prompt into literal escape codes. Behind a pipe it
// never gets a console handle; zx still echoes its output (verbose).
const $pipe = $({ stdio: ['ignore', 'pipe', 'pipe'], verbose: true })

// For probes whose failure is a normal answer — a tag that does not exist yet, a
// repo without tags. zx pipes a child's stderr to the console even when the
// failure is handled, so a plain `git rev-list` on a missing tag prints a
// `fatal:` line in the middle of the prompts. `quiet` keeps the output in the
// result and off the screen.
const $q = $({ quiet: true })

const PATHS = {
  tmpDir           : BUILD_TMP,
  serverTmpDir     : SERVER_TMP,
  dist             : DIST_DIR,
  versionTxt       : VERSION_TXT,
  changelogLatest  : 'CHANGELOG-latest.md',
  serverSetupConfig: SERVER_SETUP_CONFIG,
  mainMenu         : 'config/CustomMainMenu/mainmenu.json',
  manifest         : 'manifest.json',
  enderModpackCfg  : 'config/endermodpacktweaks/modpack.cfg',
  modlist          : 'config/crash_assistant/modlist.json',
  skipWorktree     : [
    MCINSTANCE,
    'config/crash_assistant/modlist.json',
  ],
} as const

const PARSER_OPTIONS: ParserStreamOptions = {
  headerPattern       : /^(\w*)(?:\((.*)\))?!?: (.*)$/,
  headerCorrespondence: ['type', 'scope', 'subject'],
  noteKeywords        : ['BREAKING CHANGE', 'BREAKING-CHANGE'],
}

const CURSEFORGE_FILES_URL = 'https://legacy.curseforge.com/minecraft/modpacks/enigmatica-2-expert-extended/files'

type BumpType = 'major' | 'minor' | 'patch'

/** Everything the steps after version selection need — resolved once, never recomputed. */
interface Release {
  version  : string
  baseName : string
  zip      : string
  serverZip: string
}

/** Label of the step running right now — an abort message names it instead of leaving a bare error. */
let currentStep = 'startup'

// ─────────────────────────────────────────────────────────────────────────────

async function runCli() {
  p.intro('Let\'s cook a new release! 🍳')
  try {
    await main()
  }
  catch (error) {
    p.log.error(`Step "${currentStep}" failed:\n${formatError(error)}`)
    if (!showStacks()) p.log.info('Re-run with DEBUG=1 to see stack traces.')
    p.cancel('Release aborted.')
    process.exit(1)
  }
  process.exit(0)
}

if (isDirectRun(import.meta.url)) {
  void runCli()
}

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  await step('automation', () => runAutomation())
  const release = await step('version', () => resolveVersion())
  await step('changelog', () => runChangelog(release))
  await step('tag', () => createTag(release))
  await step('build zips', () => buildZips(release))
  await step('sftp', () => runSFTP(release))

  if (!await step('push tag', () => pushTag(release))) {
    p.outro('Finished without release.')
    return
  }

  await step('publish release', () => publishRelease(release))
}

async function runAutomation() {
  if (!await confirm('🪓 Perform automation?')) return

  const { exitCode } = await $$`pnpm dev`.nothrow()
  if (exitCode !== 0)
    p.log.warn('Some dev automation tasks reported errors (see above) — continuing anyway.')
}

async function resolveVersion(): Promise<Release> {
  const oldVersion = await lastTag()

  if (!oldVersion)
    p.log.warn('No tags found — cannot suggest a version based on history.')

  const version = await promptText('Enter next version', {
    initialValue: oldVersion ? await suggestNextVersion(oldVersion) : 'v1.0.0',
    validate    : validateVersion,
  })

  // Re-running a release for the same version is routine. Only ask when the tag
  // sits on another commit — there, re-tagging silently moves it off whatever was
  // released before.
  if (version === oldVersion) {
    const [tagged, head] = await Promise.all([revParse(version), revParse('HEAD')])
    if (tagged && tagged !== head && !await confirm(
      `${version} already points at ${tagged.slice(0, 7)}, HEAD is ${head.slice(0, 7)}. Move the tag to HEAD?`
    )) {
      p.cancel('Operation cancelled.')
      process.exit(0)
    }
  }

  return makeRelease(version)
}

async function runChangelog(release: Release) {
  if (!await confirm('🧼 Working tree is clean and rebased?')) {
    p.cancel('Clean the working tree first — a release must not carry stray changes.')
    process.exit(0)
  }

  await assertCleanWorkingTree()
  const baseTag = await resolveBaseTag(release.version)
  await assertNoFixupCommits(baseTag)

  if (!await confirm('Generate Changelog?')) return

  p.note('Updating version and changelog', '📝')
  await runAllLabeled({
    [PATHS.versionTxt]     : () => writeAndVerifyVersionTxt(release.version),
    [PATHS.modlist]        : () => cleanupModlist(),
    [PATHS.changelogLatest]: () => generateChangelog(PATHS.changelogLatest, baseTag || undefined),
  })

  await noteUnignoredMods(baseTag)

  p.note('Iconify changelog and prepare files to git add', '📝')
  const fullChangelog = await fs.readFile(PATHS.changelogLatest, 'utf8')
  const modsSectionIdx = fullChangelog.indexOf('\n## Mods changes')
  if (modsSectionIdx === -1) {
    const { replaced, problems } = await iconifyFile(PATHS.changelogLatest)
    p.log.step(`Item names turned into icons: ${replaced}`)
    if (problems.length)
      await $tty`node ${ICON_CLI} ${PATHS.changelogLatest}`
  }
  else {
    const headerPart = fullChangelog.slice(0, modsSectionIdx)
    const modsPart = fullChangelog.slice(modsSectionIdx)
    await fs.writeFile(PATHS.changelogLatest, headerPart, 'utf8')
    try {
      const { replaced, problems } = await iconifyFile(PATHS.changelogLatest)
      p.log.step(`Item names turned into icons: ${replaced}`)
      if (problems.length)
        await $tty`node ${ICON_CLI} ${PATHS.changelogLatest}`
    }
    finally {
      const iconifiedHeader = await fs.readFile(PATHS.changelogLatest, 'utf8')
      await fs.writeFile(PATHS.changelogLatest, `${iconifiedHeader}${modsPart}`, 'utf8')
    }
  }

  p.note('Now manually fix changelog and close file', '✍ ')
  await $$`code --wait ${PATHS.changelogLatest}`

  // These files are normally hidden from git; unhide them for exactly one commit
  // and always hide them again, even if the commit below fails or is interrupted.
  let restorePromise: Promise<unknown> | undefined
  const restoreSkipWorktree = () => {
    restorePromise ??= gitRetry(() => $`git update-index --skip-worktree ${PATHS.skipWorktree}`)
    return restorePromise
  }
  const onSigint = () => {
    void restoreSkipWorktree().catch(() => {}).finally(() => process.exit(130))
  }
  await gitRetry(() => $`git update-index --no-skip-worktree ${PATHS.skipWorktree}`)
  process.once('SIGINT', onSigint)
  try {
    await commitVersionBump()
  }
  finally {
    process.off('SIGINT', onSigint)
    await restoreSkipWorktree()
  }
}

async function commitVersionBump() {
  const filesToCommit = [
    PATHS.versionTxt,
    PATHS.changelogLatest,
    ...PATHS.skipWorktree,
  ]

  // -f: several of these are ignored in the dev tree.
  await gitRetry(() => $`git add -f ${filesToCommit}`)

  if ((await $q`git diff --staged --quiet`.nothrow()).exitCode !== 0)
    await commitAmend('chore: 🧱CHANGELOG update, version bump')
  else
    p.log.warn('Nothing staged — version files already match. Skipping commit.')
}

/**
 * Announce mods that join the release only because their `.devonly.ignore` entry
 * was dropped.
 *
 * Nothing else in the run mentions them — the mod itself did not change, only
 * the decision to ship it. They are in the changelog's mod list now, and this
 * line is the cue to fill in their `Reason` column while the file is open.
 */
async function noteUnignoredMods(baseTag?: string) {
  const tag = baseTag || await lastTag()
  if (!tag) return

  try {
    const mods = unignoredMods(await loadReleaseSnapshots(`tags/${tag}`, msg => p.log.warn(msg)))
    if (mods.length)
      p.log.info(`No longer dev-only since ${tag} — now shipping, and listed as added:\n${mods.join('\n')}`)
  }
  catch (error) {
    // The changelog itself already survived without this; a failed extra check
    // must not abort a release.
    p.log.warn(`Could not compare the dev-only list against ${tag}: ${errMessage(error)}`)
  }
}

async function createTag(release: Release) {
  // The changelog step may have committed since the version was chosen, so this
  // is re-checked here rather than reused from `resolveVersion`.
  const [tagged, head] = await Promise.all([revParse(release.version), revParse('HEAD')])
  if (tagged && tagged === head) {
    p.log.info(`Tag ${release.version} is already on HEAD (${head.slice(0, 7)}) — nothing to tag.`)
    return
  }

  if (await confirm('Add tag?'))
    await $$`git tag -a -f -m "Next automated release" ${release.version}`
}

async function buildZips(release: Release) {
  const artifacts = [release.zip, release.serverZip]
  const existing = artifacts.filter(f => existsSync(f) && fs.statSync(f).size > 0)

  if (existing.length === artifacts.length) {
    p.log.info(`Already built:\n${existing.join('\n')}`)
    if (!await confirm('Rewrite old .zip files?')) return

    await Promise.all(artifacts.map(async f => fs.rm(f, { force: true })))
    p.note('Removed old zip files', '🪓 ')
  }
  else if (existing.length) {
    await Promise.all(existing.map(async f => fs.rm(f, { force: true })))
  }

  p.note(`Clearing tmp folders ${PATHS.tmpDir}, ${PATHS.serverTmpDir} ...`, '🪓 ')
  try {
    await Promise.all([
      fs.rm(PATHS.tmpDir, { recursive: true, force: true }),
      fs.rm(PATHS.serverTmpDir, { recursive: true, force: true }),
    ])
  }
  catch (error) {
    throw new Error(`Cannot remove TMP folders: ${errMessage(error)}\n`
      + '  Close anything holding files there (explorer, editor, MC instance) and retry.')
  }

  const tmpOverrides = resolve(PATHS.tmpDir, 'overrides/')
  await fs.mkdir(tmpOverrides, { recursive: true })

  const hasTag = Boolean(await revParse(release.version))
  p.note(`Cloning ${hasTag ? release.version : 'HEAD (untagged)'} to tmpOverrides...`, '👬 ')
  const $tmp = $$({ cwd: tmpOverrides })
  if (hasTag)
    await $tmp`git clone --depth 1 --branch ${release.version} ${`file://${resolve(process.cwd())}`} .`
  else
    await $tmp`git clone --depth 1 ${`file://${resolve(process.cwd())}`} .`
  await $tmp`git submodule init`
  await $tmp`git config submodule.mc-tools.update none`
  await $tmp`git submodule update -j8`

  const clonedVersion = (await fs.readFile(resolve(tmpOverrides, PATHS.versionTxt), 'utf8')).trim()
  if (clonedVersion !== release.version) {
    throw new Error(`${PATHS.versionTxt} in cloned ${hasTag ? `tag ${release.version}` : 'HEAD'} holds "${clonedVersion}" instead of "${release.version}".`)
  }

  // Stage server pack from the clean clone before cleanseClone deletes `server/`.
  await fs.move(resolve(tmpOverrides, 'server'), PATHS.serverTmpDir)
  await stampServerSetupConfigFile(
    resolve(PATHS.serverTmpDir, 'server-setup-config.yaml'),
    release.version,
    resolve(tmpOverrides, RELAUNCHER_CONFIG)
  )

  // Check before cleanseClone strips `___name` and deletes `minecraftinstance.json` / `dev/`.
  await checkShippedModList(
    resolve(tmpOverrides, PATHS.manifest),
    resolve(tmpOverrides, MCINSTANCE),
    resolve(tmpOverrides, DEVONLY_IGNORE)
  )

  const invariantProblems = await verifyReleaseInvariants(tmpOverrides)
  if (invariantProblems.length) {
    throw new Error(`Release invariant check failed:\n  ${invariantProblems.join('\n  ')}\n`
      + 'Fix the non-canonical files or re-run `pnpm build` (changelog/cleanup step), commit, and re-tag.')
  }

  const devonlyText = readDevonlyIgnore(resolve(tmpOverrides, DEVONLY_IGNORE))
  const cleansed = await cleanseClone(tmpOverrides, release)
  p.note(cleansed.removed.length ? formatRemoveResult(cleansed) : 'Nothing to remove', '🧹 ')

  const forbiddenMods = verifyCleansedMods(tmpOverrides, devonlyText)
  if (forbiddenMods.length) {
    throw new Error(`Forbidden dev/profile/disabled file(s) survived cleanseClone in mods/:\n  ${forbiddenMods.join('\n  ')}`)
  }

  if (cleansed.failed.length) {
    const details = cleansed.failed.map(({ file, error }) => `${file}: ${error}`).join('\n')
    p.log.warn(`${cleansed.failed.length} dev-only file(s) could not be deleted and would ship inside the release:\n${details}`)
    if (!await confirm('Build the zip anyway?')) process.exit(1)
  }

  // 7z will not create the output directory for us.
  await fs.mkdir(resolve(PATHS.dist), { recursive: true })

  p.note('Create EN .zip', '🏴 ')
  await $$({ cwd: PATHS.tmpDir })`7z a -bso0 ${release.zip} .`

  p.note('Create server zip', '📥 ')
  await $$({ cwd: PATHS.serverTmpDir })`7z a -bso0 ${release.serverZip} .`

  await assertArtifactsExist([release.zip, release.serverZip])
}

/**
 * Stop a zip whose `manifest.json` disagrees with the mod list the changelog was
 * built from.
 *
 * The manifest is the only thing that tells the launcher what to download, and a
 * different step writes it. Editing `.devonly.ignore` without re-running that
 * step ships a pack that silently lacks the mods just announced as added.
 */
async function checkShippedModList(manifestPath: string, mciPath?: string, devonlyIgnorePath?: string) {
  const problems = await manifestMismatches(manifestPath, mciPath, devonlyIgnorePath)
  if (!problems.length) return

  p.log.warn(`manifest.json does not match the release mod list:\n${problems.join('\n')}\n\n`
    + 'Run `pnpm dev:manifest`, commit, and re-tag before building.')
  if (!await confirm('Build the zip anyway?')) process.exit(1)
}

/** Strip dev-only files from the fresh clone, stamp versioned configs, and hoist `manifest.json` out of `overrides/`. */
async function cleanseClone(tmpOverrides: string, release: Release): Promise<RemoveFilesResult> {
  const s = p.spinner()
  s.start('⬅️ Cleanse and move manifest.json...')
  try {
    const cloneIgnore = ignore().add(readDevonlyIgnore(resolve(tmpOverrides, DEVONLY_IGNORE)))
    const devonlyList = getIgnoredFiles(cloneIgnore, { cwd: tmpOverrides })
      .map(f => resolve(tmpOverrides, f))

    // Delete first, so the passes below never touch a file that is on its way out.
    const removeResult = removeFiles(devonlyList)

    await Promise.all([
      stampManifestAndHoist(tmpOverrides, release.version),
      stampMainMenu(resolve(tmpOverrides, PATHS.mainMenu), release.version),
      stampEnderModpackCfg(resolve(tmpOverrides, PATHS.enderModpackCfg), release.version),
      cleanupBo3Files(tmpOverrides),
    ])

    s.stop('⬅️ Cleanse and move manifest.json done')
    return removeResult
  }
  catch (error) {
    s.error('⬅️ Cleanse failed')
    throw error
  }
}

async function runSFTP(release: Release) {
  try {
    await manageSFTP(PATHS.serverSetupConfig, release.version)
  }
  catch (error) {
    p.log.error(`SFTP step crashed: ${errMessage(error)}`)
    if (!await confirm('Continue release despite SFTP failure?'))
      process.exit(1)
  }
}

/** @returns whether the tag is now on the remote — i.e. whether publishing is safe. */
async function pushTag(release: Release): Promise<boolean> {
  if (!await revParse(release.version)) {
    p.log.warn(`Tag ${release.version} does not exist locally — skipping push and publish.`)
    return false
  }

  if (!await confirm('Push tag?')) {
    p.log.warn('Tag stays local. `gh release create` would tag the remote default branch instead — skipping publish.')
    return false
  }

  if (!await runUntilSuccess('git push', () => $pipe`git push --follow-tags`)) {
    p.log.warn('Tag is not on the remote — GitHub release would point to nothing. Skipping publish.')
    return false
  }

  process.stdout.write('\n')
  return true
}

async function publishRelease(release: Release) {
  const missing = [release.zip, release.serverZip].filter(f => !existsSync(f))
  if (missing.length) {
    p.log.error(`Cannot publish — these build artifacts are missing:\n${missing.join('\n')}`)
    p.outro('Finished without release.')
    return
  }

  const inputTitle = await promptText('Enter release title')
  if (!inputTitle) {
    p.cancel('No title provided — skipping GitHub release.')
    return
  }

  p.note('Releasing on Github ...', '🌍 ')
  const repo  = await getGitHubRepo()
  const title = `${release.version} ${inputTitle.replace(/"/g, '\'')}`.trim()

  const published = await runUntilSuccess('gh release create', () =>
    $pipe`gh release create ${release.version} --title=${title} --repo=${repo} --notes-file=${PATHS.changelogLatest} ${release.zip} ${release.serverZip}`)

  if (!published) {
    p.log.warn('Release not published. Everything else is done — publish it later without rebuilding the pack.')
    p.outro('Finished without release.')
    return
  }

  p.note('Manually mark additional file as server pack', '🚀 ')

  // A browser that refuses to open must not turn an already-published release
  // into a failed run — this is the last step, everything is done by now.
  if ((await $$`start ${CURSEFORGE_FILES_URL}`.nothrow()).exitCode !== 0)
    p.log.warn(`Could not open the browser — do it manually:\n${CURSEFORGE_FILES_URL}`)

  p.outro('Finished!')
}

// ─────────────────────────────────────────────────────────────────────────────

/** Remember what is running, so a throw from anywhere can be reported against a named step. */
async function step<T>(label: string, run: () => Promise<T>): Promise<T> {
  currentStep = label
  return run()
}

/**
 * Run a command that talks to the network, showing why it failed and offering
 * another attempt. A dropped proxy or a flaky connection should not throw away
 * an already-built pack.
 */
async function runUntilSuccess(label: string, run: () => ProcessPromise): Promise<boolean> {
  while (true) {
    const result = await run().nothrow()
    if (result.exitCode === 0)
      return true

    const reason = `${result.stderr}\n${result.stdout}`
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .pop() ?? `exit code ${result.exitCode}`

    p.log.error(`${label} failed:\n${reason}`)
    if (!await confirm(`Retry ${label}?`))
      return false
  }
}

/**
 * Commit a ref resolves to, or `''` when there is no such ref.
 *
 * `rev-list` rather than `rev-parse`: an annotated tag resolves to its own tag
 * object, which never equals the commit HEAD points at.
 */
async function revParse(ref: string): Promise<string> {
  const result = await $q`git rev-list -n 1 ${ref}`.nothrow()
  return result.exitCode === 0 ? result.stdout.trim() : ''
}

/** Newest tag reachable from `ref` — the release this one is compared against. `''` when the repo has none. */
async function lastTag(ref = 'HEAD'): Promise<string> {
  const described = await $q`git describe --tags --abbrev=0 ${ref}`.nothrow()
  return described.exitCode === 0 ? described.stdout.trim() : ''
}

/** Previous release tag to compare against, stepping behind `latest` when re-running or moving an existing tag. */
async function resolveBaseTag(version: string): Promise<string> {
  const latest = await lastTag()
  if (!latest) return ''
  if (latest === version) return lastTag(`${latest}~1`)
  return latest
}

/** Reject un-squashed autosquash commits before generating a player changelog. */
async function assertNoFixupCommits(baseTag: string) {
  const range = baseTag ? `${baseTag}..HEAD` : 'HEAD'
  const res = await $q`git log ${range} ${'--grep=^(fixup|squash|amend)! '} --extended-regexp --regexp-ignore-case --oneline`.nothrow()
  if (res.exitCode !== 0) return

  const fixups = res.stdout.trim()
  if (fixups) {
    throw new Error(
      `Found un-squashed autosquash commit(s) in ${range}:\n  ${fixups.split(/\r?\n/).join('\n  ')}\n`
      + 'Squash or rebase them (`git rebase -i --autosquash`) before generating the release changelog.'
    )
  }
}

/** Index writes race with editors and file watchers on Windows; one short retry clears it. */
function gitRetry(run: () => ProcessPromise) {
  return retry(2, '1s', run)
}

async function promptText(
  message: string,
  options: { initialValue?: string, validate?: (value: string | undefined) => string | undefined } = {}
): Promise<string> {
  const input = await p.text({ message, ...options })

  if (p.isCancel(input)) {
    p.cancel('Operation cancelled.')
    process.exit(0)
  }

  return input?.trim() ?? ''
}

export function makeRelease(version: string): Release {
  const baseName = `E2E-Extended-${version}`
  const base     = resolve(PATHS.dist, baseName)
  return { version, baseName, zip: `${base}.zip`, serverZip: `${base}-server.zip` }
}

async function suggestNextVersion(oldTag: string): Promise<string> {
  try {
    const client = new ConventionalGitClient(process.cwd())
    const commits: Commit[] = []
    for await (const commit of client.getCommits({ from: oldTag }, PARSER_OPTIONS))
      commits.push(commit)

    const hasBreaking = commits.some(c => c.notes.some(n => n.title.toUpperCase().includes('BREAKING')))
    const hasFeat     = commits.some(c => c.type === 'feat')
    const bumpType: BumpType = hasBreaking ? 'major' : hasFeat ? 'minor' : 'patch'

    return bumpVersion(oldTag, bumpType)
  }
  catch {
    return oldTag
  }
}

function bumpVersion(version: string, bump: BumpType): string {
  const match = SEMVER_RE.exec(version)
  if (!match) return version

  const [, prefix]            = match
  const [major, minor, patch] = match.slice(2, 5).map(Number)

  switch (bump) {
    case 'major': return `${prefix}${major + 1}.0.0`
    case 'minor': return `${prefix}${major}.${minor + 1}.0`
    case 'patch': return `${prefix}${major}.${minor}.${patch + 1}`
  }
}

function validateVersion(value: string | undefined): string | undefined {
  if (!SEMVER_RE.test(value?.trim() ?? ''))
    return 'Version must follow SemVer (e.g. v1.2.3)'
}

async function getGitHubRepo(): Promise<string> {
  const remote = await $q`git remote get-url origin`.nothrow()
  if (remote.exitCode === 0) {
    const match = remote.stdout.trim().match(/[:/]([^/]+\/[^/.]+)(?:\.git)?$/)
    if (match?.[1]) return match[1]
  }
  return REPO
}

/**
 * Collect tracked working-tree changes that actually block a release build.
 * Ignores `skipWorktree` entries, the dev-only `mc-tools` submodule, stat-dirty
 * clean-filtered configs whose cleaned content matches the index, and tracked
 * `mods/*.jar` entries temporarily renamed to `.jar.disabled` by `reducer`.
 */
export async function findBlockingDirtyFiles(opts: {
  cwd?         : string
  skipWorktree?: readonly string[]
  warn?        : (msg: string) => void
} = {}): Promise<string[]> {
  const cwd = opts.cwd ?? process.cwd()
  const status = spawnSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=no'], {
    cwd,
    encoding : 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (status.error || status.status !== 0) {
    throw new Error(`git status failed (exit ${status.status ?? -1}): ${(status.error?.message ?? status.stderr ?? '').trim()}`)
  }

  const skip = new Set(opts.skipWorktree ?? PATHS.skipWorktree)
  const tokens = status.stdout.split('\0').filter(Boolean)
  const dirty: string[] = []

  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i]
    const xy = entry.slice(0, 2)
    const file = entry.slice(3)
    if (xy[0] === 'R' || xy[0] === 'C') i++

    if (skip.has(file)) continue

    if (file === 'mc-tools' && xy === ' M') {
      opts.warn?.('Ignoring unstaged mc-tools submodule state (dev-only, excluded from release).')
      continue
    }

    if (xy === ' M') {
      const diff = spawnSync('git', ['diff', '--quiet', '--', file], { cwd })
      if (!diff.error && diff.status === 0) continue
    }

    if (xy === ' D' && /^mods\/.+\.jar$/i.test(file) && existsSync(resolve(cwd, `${file}.disabled`))) {
      opts.warn?.(`Ignoring reducer-disabled tracked mod ${file} (${file}.disabled exists; HEAD still has it).`)
      continue
    }

    dirty.push(`${xy} ${file}`)
  }

  return dirty
}

/** Fail loudly if any tracked files (outside clean-filtered/dev-only exceptions) have uncommitted changes before tagging. */
async function assertCleanWorkingTree() {
  const dirty = await findBlockingDirtyFiles({ warn: msg => p.log.warn(msg) })
  if (dirty.length) {
    throw new Error(
      `Working tree has uncommitted tracked changes (e.g. from pnpm dev):\n  ${dirty.join('\n  ')}\n`
      + 'Commit or revert them before generating the changelog and tagging.'
    )
  }
}

/** Write `dev/version.txt` and verify the exact version is persisted. */
async function writeAndVerifyVersionTxt(version: string) {
  await fs.writeFile(PATHS.versionTxt, version, 'utf8')
  const actual = (await fs.readFile(PATHS.versionTxt, 'utf8')).trim()
  if (actual !== version) {
    throw new Error(`Verification failed for ${PATHS.versionTxt}: expected "${version}", got "${actual}".`)
  }
}

/** Fail loudly if any staged file still holds a unique sentinel placeholder. */
function assertNoSentinelPlaceholders(content: string, filePath: string) {
  if (content.includes(MODPACK_URL_PLACEHOLDER)) {
    throw new Error(`Unresolved ${MODPACK_URL_PLACEHOLDER} placeholder remains in ${filePath}.`)
  }
}

/** Stamp release version into staged `manifest.json`, strip `___name`, verify, and hoist to zip root. */
export async function stampManifestAndHoist(tmpOverrides: string, version: string) {
  const tmpManifest = resolve(tmpOverrides, PATHS.manifest)
  const source = await fs.readFile(tmpManifest, 'utf8')
  const matches = source.match(/^ {2}"version"\s*:/gm)
  if (matches?.length !== 1) {
    throw new Error(`Expected 1 "version" field in ${tmpManifest}, found ${matches?.length ?? 0}.`)
  }

  const stamped = source
    .replace(/(^ {2}"version"\s*:\s*")[^"]*("\s*,)/m, `$1${version}$2`)
    .replace(/"___name"\s*:\s*"(?:[^"\\]|\\.)*"\s*,|,\s*"___name"\s*:\s*"(?:[^"\\]|\\.)*"/g, '')
  await fs.writeFile(tmpManifest, stamped, 'utf8')

  const raw = await fs.readFile(tmpManifest, 'utf8')
  assertNoSentinelPlaceholders(raw, tmpManifest)
  const parsed = JSON.parse(raw) as { version?: unknown, files?: { ___name?: unknown }[] }
  if (parsed.version !== version) {
    throw new Error(`Verification failed for ${tmpManifest}: expected version "${version}", got ${JSON.stringify(parsed.version)}.`)
  }
  if (parsed.files?.some(f => '___name' in f)) {
    throw new Error(`Verification failed for ${tmpManifest}: "___name" fields were not stripped.`)
  }

  await fs.rename(tmpManifest, resolve(tmpOverrides, '../manifest.json'))
}

/** Stamp release version into staged CustomMainMenu config without relying on JSON key order. */
export async function stampMainMenu(filePath: string, version: string) {
  const menu = JSON.parse(await fs.readFile(filePath, 'utf8')) as {
    labels?: { version_num?: { text?: unknown } }
  }
  if (!menu.labels?.version_num || typeof menu.labels.version_num.text !== 'string') {
    throw new Error(`Expected labels.version_num.text in ${filePath}.`)
  }

  menu.labels.version_num.text = version
  await fs.writeFile(filePath, `${JSON.stringify(menu, null, 2)}\n`, 'utf8')

  const raw = await fs.readFile(filePath, 'utf8')
  assertNoSentinelPlaceholders(raw, filePath)
  const verified = JSON.parse(raw) as { labels?: { version_num?: { text?: unknown } } }
  if (verified.labels?.version_num?.text !== version) {
    throw new Error(`Verification failed for ${filePath}: expected labels.version_num.text "${version}".`)
  }
}

/** Stamp release version into staged EnderModpackTweaks config, preserving CRLF/LF. */
export async function stampEnderModpackCfg(filePath: string, version: string) {
  await replaceExactlyOnce(
    filePath,
    /^(\s*S\s*:\s*"\[\d+\] Modpack Version"\s*=\s*)[^\r\n]*/m,
    `$1${version}`
  )

  const raw = await fs.readFile(filePath, 'utf8')
  assertNoSentinelPlaceholders(raw, filePath)
  const match = raw.match(/^\s*S\s*:\s*"\[\d+\] Modpack Version"\s*=\s*([^\r\n]*)/m)
  if (match?.[1] !== version) {
    throw new Error(`Verification failed for ${filePath}: expected Modpack Version "${version}", got "${match?.[1] ?? '<missing>'}".`)
  }
}

async function replaceExactlyOnce(filePath: string, from: RegExp, to: string) {
  const content = await fs.readFile(filePath, 'utf8')
  const globalFlags = from.flags.includes('g') ? from.flags : `${from.flags}g`
  const matches = content.match(new RegExp(from.source, globalFlags))
  if (matches?.length !== 1) {
    throw new Error(`Expected 1 match in ${filePath} for ${from}, found ${matches?.length ?? 0}.`)
  }
  await fs.writeFile(filePath, content.replace(from, to), 'utf8')
}

/** Verify built release archives exist and are non-empty before proceeding. */
async function assertArtifactsExist(paths: string[]) {
  for (const filePath of paths) {
    if (!existsSync(filePath)) {
      throw new Error(`Expected release artifact was not created: ${filePath}`)
    }
    const { size } = await fs.stat(filePath)
    if (size === 0) {
      throw new Error(`Release artifact is empty (0 bytes): ${filePath}`)
    }
  }
}

const RELEASE_CANONICAL_CONFIGS = [
  'config/relauncher.json',
  'config/loliasm.cfg',
  'config/Universal Tweaks - Bugfixes.cfg',
  'config/splash.properties',
  'config/forge_early.cfg',
  'config/flare/flare.cfg',
] as const

const MODLOADER_KEY_RE = /\(modloader\)$/i
const FORBIDDEN_SHIPPED_MOD_RE = /^(?:e2ee-agent|baritone-|OptiFine_)|\.disabled/i

function parseModlistJson(raw: string): Record<string, unknown> {
  return JSON.parse(raw.replace(/^\uFEFF/, '')) as Record<string, unknown>
}

/** Build the authoritative set of `.jar` basenames that ship in `mods/`. */
export function computeExpectedModlistJars(
  mci: Minecraftinstance,
  devonlyIgnoreText: string,
  trackedModPaths: readonly string[]
): Set<string> {
  const devonly = ignore().add(devonlyIgnoreText)
  const expected = new Set<string>()

  for (const addon of releaseAddons(mci, devonlyIgnoreText)) {
    const fileName = addon.installedFile?.fileName
    if (fileName && fileName.toLowerCase().endsWith('.jar') && !devonly.ignores(`mods/${fileName}`)) {
      expected.add(fileName)
    }
  }

  for (const relPath of trackedModPaths) {
    const normalized = relPath.replace(/\\/g, '/')
    if (!/^mods\/(?:.+\/)?[^/]+\.jar$/i.test(normalized)) continue
    if (devonly.ignores(normalized)) continue
    expected.add(normalized.slice(normalized.lastIndexOf('/') + 1))
  }

  return expected
}

/**
 * Reconcile a Crash Assistant modlist against the authoritative shipped jar set:
 * - preserves `(modloader)` entries
 * - drops dev-only, agent, or ad-hoc jars not in `expectedJars`
 * - backfills missing shipped jars from `headModlist` so reduced boots cannot truncate it
 */
export function reconcileModlist(
  live: Record<string, unknown>,
  head: Record<string, unknown>,
  expectedJars: ReadonlySet<string>
): { result: Record<string, unknown>, dropped: string[], backfilled: string[], missing: string[] } {
  const result: Record<string, unknown> = {}
  const dropped: string[] = []
  const backfilled: string[] = []
  const missing: string[] = []

  for (const [key, value] of Object.entries(live)) {
    if (MODLOADER_KEY_RE.test(key) || expectedJars.has(key)) {
      result[key] = value
    }
    else {
      dropped.push(key)
    }
  }

  for (const jar of expectedJars) {
    if (jar in result) continue
    if (jar in head) {
      result[jar] = head[jar]
      backfilled.push(jar)
    }
    else {
      missing.push(jar)
    }
  }

  return { result, dropped, backfilled, missing }
}

async function loadExpectedModlistJars(baseDir = process.cwd()): Promise<Set<string>> {
  const mci = JSON.parse(await fs.readFile(resolve(baseDir, MCINSTANCE), 'utf8')) as Minecraftinstance
  const devonlyText = readDevonlyIgnore(resolve(baseDir, DEVONLY_IGNORE))
  const trackedRes = spawnSync('git', ['ls-files', '--', 'mods/*.jar'], {
    cwd      : baseDir,
    encoding : 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if ((trackedRes.error || trackedRes.status !== 0) && existsSync(resolve(baseDir, '.git'))) {
    throw new Error(`git ls-files failed (exit ${trackedRes.status ?? -1}): ${(trackedRes.error?.message ?? trackedRes.stderr ?? '').trim()}`)
  }
  const tracked = !trackedRes.error && trackedRes.status === 0
    ? trackedRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    : []
  return computeExpectedModlistJars(mci, devonlyText, tracked)
}

/** Verify canonical clean-filtered configs and `modlist.json` inside the staged clone before zipping. */
export async function verifyReleaseInvariants(tmpOverrides: string): Promise<string[]> {
  const problems: string[] = []

  for (const relPath of RELEASE_CANONICAL_CONFIGS) {
    const abs = resolve(tmpOverrides, relPath)
    if (!existsSync(abs)) continue
    const raw = (await fs.readFile(abs, 'utf8')).replace(/\r\n/g, '\n')
    const cleaned = applyFilter('clean', relPath, Buffer.from(raw, 'utf8')).toString('utf8')
    if (raw !== cleaned) {
      problems.push(`${relPath} contains non-canonical dev/profile/agent overrides`)
    }
  }

  const modlistPath = resolve(tmpOverrides, PATHS.modlist)
  const mciPath = resolve(tmpOverrides, MCINSTANCE)
  if (existsSync(modlistPath) && existsSync(mciPath)) {
    const expectedJars = await loadExpectedModlistJars(tmpOverrides)
    const modlist = parseModlistJson(await fs.readFile(modlistPath, 'utf8'))
    for (const key of Object.keys(modlist)) {
      if (!MODLOADER_KEY_RE.test(key) && !expectedJars.has(key)) {
        problems.push(`${PATHS.modlist} contains non-shipped/dev entry: ${key}`)
      }
    }
    const presentJars = Object.keys(modlist).filter(k => !MODLOADER_KEY_RE.test(k)).length
    if (expectedJars.size > 0 && presentJars < Math.floor(expectedJars.size * 0.8)) {
      problems.push(`${PATHS.modlist} looks truncated (${presentJars} jars vs ${expectedJars.size} expected)`)
    }
  }

  return problems
}

function walkRelativeFiles(dir: string, prefix = ''): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      out.push(...walkRelativeFiles(resolve(dir, entry.name), rel))
    }
    else {
      out.push(rel)
    }
  }
  return out
}

/** Fail if any forbidden dev/agent/profile/disabled file survived `cleanseClone` anywhere inside `mods/`. */
export function verifyCleansedMods(tmpOverrides: string, devonlyIgnoreText?: string): string[] {
  const modsDir = resolve(tmpOverrides, 'mods')
  if (!existsSync(modsDir)) return []
  const devonly = devonlyIgnoreText ? ignore().add(devonlyIgnoreText) : null
  return walkRelativeFiles(modsDir).filter((rel) => {
    const name = rel.slice(rel.lastIndexOf('/') + 1)
    return FORBIDDEN_SHIPPED_MOD_RE.test(name) || (devonly?.ignores(`mods/${rel}`) ?? false)
  })
}

/** Reconcile `config/crash_assistant/modlist.json` against the authoritative shipped `mods/`. */
async function cleanupModlist() {
  let live: Record<string, unknown> = {}
  try {
    live = parseModlistJson(await fs.readFile(PATHS.modlist, 'utf8'))
  }
  catch (err) {
    p.log.warn(`Could not read/parse live ${PATHS.modlist} (${errMessage(err)}); rebuilding from HEAD.`)
  }
  const headRes = spawnSync('git', ['show', `HEAD:${PATHS.modlist}`], {
    encoding : 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (headRes.error) throw headRes.error
  const headMissing = headRes.status !== 0 && /exists on disk, but not in|does not exist in/i.test(headRes.stderr ?? '')
  if (headRes.status !== 0 && !headMissing) {
    throw new Error(`git show HEAD:${PATHS.modlist} failed (exit ${headRes.status ?? -1}): ${(headRes.stderr ?? '').trim()}`)
  }
  const head = headRes.status === 0 ? parseModlistJson(headRes.stdout) : {}
  const expectedJars = await loadExpectedModlistJars()
  const { result, dropped, backfilled, missing } = reconcileModlist(live, head, expectedJars)

  const keptJars = Object.keys(result).filter(k => !MODLOADER_KEY_RE.test(k)).length
  if (expectedJars.size > 0 && keptJars < Math.floor(expectedJars.size * 0.8)) {
    throw new Error(`Refusing to write truncated ${PATHS.modlist} (${keptJars} jars vs ${expectedJars.size} expected).`)
  }

  if (dropped.length) p.log.info(`Dropped ${dropped.length} non-shipped modlist entry/entries: ${dropped.join(', ')}`)
  if (backfilled.length) p.log.info(`Backfilled ${backfilled.length} missing modlist entry/entries from HEAD.`)
  if (missing.length) p.log.warn(`${missing.length} shipped jar(s) missing from both live and HEAD modlist.json: ${missing.join(', ')}`)

  await fs.writeFile(PATHS.modlist, JSON.stringify(result, null, 2))
}

/** OTG `.bo3` files are huge; comments and blank lines are pure download weight. */
async function cleanupBo3Files(baseDir: string) {
  const files = await glob(`${baseDir}/mods/OpenTerrainGenerator/worlds/**/*.bo3`)
  await Promise.all(files.map(async (file) => {
    const content = await fs.readFile(file, 'utf8')
    const cleaned = content
      .split('\n')
      // Trim first: these files are CRLF, so a "blank" line is `\r`, not ``.
      .filter((line) => {
        const trimmed = line.trim()
        return trimmed !== '' && !trimmed.startsWith('#')
      })
      .join('\n')
    await fs.writeFile(file, cleaned, 'utf8')
  }))
}

function errMessage(error: unknown): string {
  return formatError(error)
}
