import type { Minecraftinstance } from '../../mc-tools/packages/curseforge/src/minecraftinstance.js'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import ignore from 'ignore'
import {
  computeExpectedModlistJars,
  findBlockingDirtyFiles,
  reconcileModlist,
  verifyCleansedMods,
  verifyReleaseInvariants,
} from '../make_pack.js'
import { revertProfileOptions } from '../profile.js'
import { readDevonlyIgnore } from './devonly.js'
import { buildDevTaskCommand } from './run-dev.js'
import { evaluateCraftTweakerLog, evaluateDebugLog, isFullTellmeItems } from './runtime_guard.js'

function git(cwd: string, ...args: string[]) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (res.error || res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.error?.message ?? res.stderr}`)
  }
  return res.stdout
}

describe('revertProfileOptions', () => {
  it('reverts overridden profile keys in memory without touching unrelated keys', () => {
    const live = 'ofFogType:3\r\nofLagometer:false\r\nofConnectedTextures:3\r\ntempKey:1\r\n'
    const saved = { ofLagometer: 'true', ofConnectedTextures: '2', tempKey: null }
    assert.equal(
      revertProfileOptions(live, saved, ':'),
      'ofFogType:3\r\nofLagometer:true\r\nofConnectedTextures:2\r\n'
    )
  })
})

describe('evaluateDebugLog', () => {
  const fullIds = Array.from({ length: 380 }, (_, i) => `mod${i}`).join(', ')
  const finishLine = '[16:24:35] [Client thread/INFO] [VintageFix]: Game launch took 245.265 seconds\n'

  it('accepts a completed full clean boot', () => {
    const log = `[main/DEBUG] [Cleanroom]: Discovered mod ids: ${fullIds}\n${finishLine}`
    assert.equal(evaluateDebugLog(log, 400).isFullCleanBoot, true)
  })

  it('rejects crashed/incomplete boots even with an early HammerLib FML bar finish', () => {
    const log = `[main/DEBUG] [Cleanroom]: Discovered mod ids: ${fullIds}\n[16:22:48] [Client thread/DEBUG] [FML]: Bar Finished: Loading took 0.083s\n`
    const res = evaluateDebugLog(log, 400)
    assert.equal(res.isFullCleanBoot, false)
    assert.match(res.reasons.join('; '), /did not finish loading/)
  })

  it('rejects reduced, OptiFine, and Flare boots', () => {
    const reduced = evaluateDebugLog(`[Cleanroom]: Discovered mod ids: a, b, c\n${finishLine}`, 400)
    assert.equal(reduced.isFullCleanBoot, false)
    assert.match(reduced.reasons.join('; '), /reduced mod count/)

    const optifine = evaluateDebugLog(`[Cleanroom]: Discovered mod ids: ${fullIds}\n[OptiFine] Version G5\n${finishLine}`, 400)
    assert.equal(optifine.isFullCleanBoot, false)
    assert.match(optifine.reasons.join('; '), /OptiFine/)

    for (const flareLine of [
      '[Flare]: Started profiling stage CONSTRUCTION',
      'Sampler finished for stage: INIT. Report: https://example.invalid',
    ]) {
      const flare = evaluateDebugLog(`[Cleanroom]: Discovered mod ids: ${fullIds}\n${flareLine}\n${finishLine}`, 400)
      assert.equal(flare.isFullCleanBoot, false)
      assert.match(flare.reasons.join('; '), /Flare/)
    }
  })
})

describe('evaluateCraftTweakerLog', () => {
  it('accepts healthy completed log and rejects empty, incomplete, or error logs', () => {
    assert.equal(evaluateCraftTweakerLog('').isHealthy, false)
    assert.equal(evaluateCraftTweakerLog('[INITIALIZATION][CLIENT][INFO] ok\n').isHealthy, false)
    assert.equal(evaluateCraftTweakerLog('[INITIALIZATION][CLIENT][INFO] ok\n[SERVER_STARTED][CLIENT][INFO] done\n').isHealthy, true)
    assert.equal(evaluateCraftTweakerLog('[INITIALIZATION][CLIENT][INFO] ok\n[ERROR] boom\n[SERVER_STARTED][CLIENT][INFO] done\n').isHealthy, false)
  })
})

describe('isFullTellmeItems', () => {
  it('rejects split/truncated items CSV and accepts diverse full dump', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-tm-'))
    try {
      const manifest = join(dir, 'manifest.json')
      writeFileSync(manifest, JSON.stringify({ files: Array.from({ length: 100 }, () => ({})) }))

      const truncated = Array.from({ length: 1200 }, (_, i) => ({ 'Registry name': `minecraft:item_${i}` }))
      assert.equal(isFullTellmeItems(truncated, manifest), false)

      const full = Array.from({ length: 1200 }, (_, i) => ({ 'Registry name': `mod${i % 40}:item_${i}` }))
      assert.equal(isFullTellmeItems(full, manifest), true)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('reconcileModlist & computeExpectedModlistJars', () => {
  it('drops dev/agent/ad-hoc jars, preserves modloader, handles nested tracked jars, and backfills from HEAD', () => {
    const mci = {
      installedAddons: [
        { addonID: 1, name: 'KeepMod', installedFile: { id: 10, fileName: 'KeepMod-1.0.jar', fileNameOnDisk: 'KeepMod-1.0.jar', isAvailable: true } },
        { addonID: 2, name: 'DevMod', installedFile: { id: 20, fileName: 'LagGoggles-1.0.jar', fileNameOnDisk: 'LagGoggles-1.0.jar', isAvailable: true } },
        { addonID: 3, name: 'DarkMode', installedFile: { id: 30, fileName: 'Dark Mode-2.5.1.zip', fileNameOnDisk: 'Dark Mode-2.5.1.zip', isAvailable: true } },
      ],
    } as unknown as Minecraftinstance
    const ignoreText = 'mods/LagGoggles-*\nmods/e2ee-agent*\n'
    const expected = computeExpectedModlistJars(mci, ignoreText, [
      'mods/Nutrition-1.12.2-4.9.0.jar',
      'mods/1.12.2/NestedLib-1.0.jar',
    ])
    assert.deepEqual([...expected].sort(), ['KeepMod-1.0.jar', 'NestedLib-1.0.jar', 'Nutrition-1.12.2-4.9.0.jar'])

    const live = {
      'cleanroom-0.6.13-alpha.jar (modloader)': { modId: 'forge' },
      'KeepMod-1.0.jar': { modId: 'keep' },
      'e2ee-agent.jar': { modId: 'e2eeagent' },
      '!!fastucp.jar': { modId: 'fastucp' },
      'LagGoggles-1.0.jar': { modId: 'laggoggles' },
    }
    const head = {
      'Nutrition-1.12.2-4.9.0.jar': { modId: 'nutrition' },
      'NestedLib-1.0.jar': { modId: 'nestedlib' },
    }
    const res = reconcileModlist(live, head, expected)
    assert.deepEqual(Object.keys(res.result).sort(), [
      'KeepMod-1.0.jar',
      'NestedLib-1.0.jar',
      'Nutrition-1.12.2-4.9.0.jar',
      'cleanroom-0.6.13-alpha.jar (modloader)',
    ])
    assert.deepEqual(res.dropped.sort(), ['!!fastucp.jar', 'LagGoggles-1.0.jar', 'e2ee-agent.jar'])
    assert.deepEqual(res.backfilled.sort(), ['NestedLib-1.0.jar', 'Nutrition-1.12.2-4.9.0.jar'])
    assert.deepEqual(res.missing, [])
  })
})

describe('verifyReleaseInvariants, verifyCleansedMods & devonly ignore', () => {
  it('flags non-canonical configs and recursively flags forbidden/devonly jars under mods/', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-inv-'))
    try {
      mkdirSync(join(dir, 'config/flare'), { recursive: true })
      mkdirSync(join(dir, 'mods/1.12.2'), { recursive: true })
      writeFileSync(join(dir, 'config/forge_early.cfg'), '    B:DISABLE_PATCH_MOD_CHECK=true\n')
      writeFileSync(join(dir, 'config/flare/flare.cfg'), '    S:stages <\n        INIT\n     >\n')
      writeFileSync(join(dir, 'mods/e2ee-agent.jar'), 'x')
      writeFileSync(join(dir, 'mods/Foo.jar.disabled'), 'x')
      writeFileSync(join(dir, 'mods/1.12.2/LagGoggles-1.0.jar'), 'x')
      writeFileSync(join(dir, 'mods/1.12.2/Bar.jar.disabled'), 'x')
      writeFileSync(join(dir, 'mods/Ok.jar'), 'x')

      const problems = await verifyReleaseInvariants(dir)
      assert.equal(problems.length, 2)
      assert.ok(problems.some(p => p.includes('forge_early.cfg')))
      assert.ok(problems.some(p => p.includes('flare.cfg')))

      const forbidden = verifyCleansedMods(dir, 'mods/**/LagGoggles-*\n').sort()
      assert.deepEqual(forbidden, [
        '1.12.2/Bar.jar.disabled',
        '1.12.2/LagGoggles-1.0.jar',
        'Foo.jar.disabled',
        'e2ee-agent.jar',
      ])
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('ignores dev/agent/disabled paths in repo dev/.devonly.ignore without ignoring shipped files', () => {
    const ig = ignore().add(readDevonlyIgnore())
    assert.equal(ig.ignores('config/probezs.cfg'), true)
    assert.equal(ig.ignores('mods/e2ee-agent.jar'), true)
    assert.equal(ig.ignores('mods/Foo.jar.disabled'), true)
    assert.equal(ig.ignores('mods/1.12.2/Foo.jar.disabled'), true)
    assert.equal(ig.ignores('mods/Nutrition-1.12.2-4.9.0.jar'), false)
    assert.equal(ig.ignores('config/enderio/enderio.cfg'), false)
  })
})

describe('findBlockingDirtyFiles', () => {
  it('handles reducer-disabled tracked jars, real edits, and staged vs unstaged mc-tools', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-dirty-'))
    const sub = mkdtempSync(join(tmpdir(), 'e2ee-sub-'))
    try {
      git(sub, 'init')
      git(sub, 'config', 'user.email', 'test@example.invalid')
      git(sub, 'config', 'user.name', 'Test')
      writeFileSync(join(sub, 'a.txt'), '1\n')
      git(sub, 'add', '.')
      git(sub, 'commit', '-m', 'sub1')
      writeFileSync(join(sub, 'a.txt'), '2\n')
      git(sub, 'add', '.')
      git(sub, 'commit', '-m', 'sub2')
      const subSha1 = git(sub, 'rev-parse', 'HEAD~1').trim()
      const subSha2 = git(sub, 'rev-parse', 'HEAD').trim()

      git(dir, 'init')
      git(dir, 'config', 'user.email', 'test@example.invalid')
      git(dir, 'config', 'user.name', 'Test')
      git(dir, 'config', 'protocol.file.allow', 'always')
      mkdirSync(join(dir, 'mods'), { recursive: true })
      writeFileSync(join(dir, 'mods/Nutrition-1.12.2-4.9.0.jar'), 'jar')
      writeFileSync(join(dir, 'tracked.txt'), 'base\n')
      git(dir, 'add', '.')
      git(dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', sub, 'mc-tools')
      git(dir, '-C', join(dir, 'mc-tools'), 'checkout', subSha1)
      git(dir, 'add', 'mc-tools')
      git(dir, 'commit', '-m', 'init')

      // Unstaged mc-tools + reducer-disabled tracked jar should be skipped with warnings.
      git(dir, '-C', join(dir, 'mc-tools'), 'checkout', subSha2)
      renameSync(join(dir, 'mods/Nutrition-1.12.2-4.9.0.jar'), join(dir, 'mods/Nutrition-1.12.2-4.9.0.jar.disabled'))
      const warnings: string[] = []
      assert.deepEqual(await findBlockingDirtyFiles({ cwd: dir, skipWorktree: [], warn: m => warnings.push(m) }), [])
      assert.equal(warnings.length, 2)

      // Staged mc-tools bump and real file edit must block.
      git(dir, 'add', 'mc-tools')
      writeFileSync(join(dir, 'tracked.txt'), 'changed\n')
      const blocking = await findBlockingDirtyFiles({ cwd: dir, skipWorktree: [] })
      assert.ok(blocking.includes('M  mc-tools'))
      assert.ok(blocking.includes(' M tracked.txt'))
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
      rmSync(sub, { recursive: true, force: true })
    }
  })
})

describe('buildDevTaskCommand', () => {
  it('invokes pnpm with --silent before run so flags are not forwarded to scripts', () => {
    const cmd = buildDevTaskCommand('dev:modlist')
    assert.equal(cmd, 'pnpm --silent run dev:modlist')
    assert.doesNotMatch(cmd, /\bnpm\b/)
  })
})
