/**
 * Configure local Git hooks, commit message template, and unified long-running
 * filter-process driver without Husky's 14-stub wrapper overhead.
 *
 * Installs a launcher + fallback copy of `git-filter-process.mjs` and a copy of
 * `.gitmessage` inside the shared git common dir so `git worktree add`,
 * cross-era checkouts, `git bisect`, and rebases across commits keep working
 * even before `dev/` or `.gitmessage` exists in the working tree.
 *
 * Runs automatically on `pnpm install` via `"prepare"` in package.json.
 * Safe no-op outside a git checkout (e.g. unpacked tarball / CI artifact).
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'

function writeFileIfChanged(dest, content) {
  const next = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
  try {
    if (readFileSync(dest).equals(next)) return
  }
  catch { /* missing */ }
  const tmp = `${dest}.${process.pid}.tmp`
  writeFileSync(tmp, next)
  try {
    renameSync(tmp, dest)
  }
  catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

function readLocalConfig() {
  const map = new Map()
  try {
    const out = execFileSync('git', ['config', '--local', '--list', '--null'], { encoding: 'utf8' })
    for (const entry of out.split('\0')) {
      const idx = entry.indexOf('\n')
      if (idx > 0) map.set(entry.slice(0, idx).toLowerCase(), entry.slice(idx + 1))
    }
  }
  catch { /* empty */ }
  return map
}

if (existsSync('.git')) {
  const commonDir = resolve(
    execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim()
  )
  const fallbackPath = resolve(commonDir, 'e2ee-filter-fallback.mjs').replace(/\\/g, '/')
  const launcherPath = resolve(commonDir, 'e2ee-filter-launcher.mjs').replace(/\\/g, '/')
  const templatePath = resolve(commonDir, 'e2ee-commit-template').replace(/\\/g, '/')

  writeFileIfChanged(fallbackPath, readFileSync('dev/hooks/git-filter-process.mjs'))
  writeFileIfChanged(templatePath, readFileSync('.gitmessage'))
  writeFileIfChanged(launcherPath, [
    'import { existsSync } from \'node:fs\'',
    'import { resolve } from \'node:path\'',
    'import { pathToFileURL } from \'node:url\'',
    'const local = resolve(\'dev/hooks/git-filter-process.mjs\')',
    `const target = existsSync(local) ? local : ${JSON.stringify(fallbackPath)}`,
    'const { runServer } = await import(pathToFileURL(target).href)',
    'await runServer()',
    '',
  ].join('\n'))

  const currentConfig = readLocalConfig()
  const settings = [
    ['core.hooksPath', '.githooks'],
    ['commit.template', templatePath],
    ['filter.e2ee.process', `node "${launcherPath}"`],
    ['filter.e2ee.required', 'true'],
    ['diff.autoRefreshIndex', 'false'],
  ]
  for (const [key, value] of settings) {
    if (currentConfig.get(key.toLowerCase()) !== value)
      execFileSync('git', ['config', '--local', key, value], { stdio: 'inherit' })
  }
}
