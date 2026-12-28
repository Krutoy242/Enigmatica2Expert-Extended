import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  applyReversibleKvOptions,
  compareVersionParts,
  findLatestShaderPack,
  migrateShaderSettings,
  parseShaderSettingsVersion,
  parseShaderVersion,
  setKvOption,
} from './profile.ts'

describe('shader version discovery', () => {
  it('parses zip, directory, and settings versions numerically', () => {
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1.zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1a.zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1 (best).zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1a (custom).zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1rc1.zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1rc1-fix.zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1rc1.2.zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v8.2.09p1_edited.zip', 'BSL'), [8, 2, 9])
    assert.deepEqual(parseShaderVersion('BSL v10.1.1.zip', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v10.1.1_rev.2', 'BSL'), [10, 1, 1])
    assert.deepEqual(parseShaderVersion('BSL_v8.2.09.zip', 'BSL'), [8, 2, 9])
    assert.deepEqual(parseShaderVersion('BSL_v10.2', 'BSL'), [10, 2])
    assert.equal(parseShaderVersion('__rzi_0.708', 'BSL'), null)
    assert.equal(parseShaderVersion('BSL_v10.1.1.zip.txt', 'BSL'), null)
    assert.equal(parseShaderVersion('BSL_v10.1.1.zip.bak', 'BSL'), null)
    assert.equal(parseShaderVersion('BSL_v10.1.1.zip.old', 'BSL'), null)
    assert.equal(parseShaderVersion('BSL_v10.1.1.disabled', 'BSL'), null)
    assert.equal(parseShaderVersion('BSL_v10.1.1.zip', 'BSL', 'dir'), null)
    assert.equal(parseShaderVersion('BSL_v10.1.1', 'BSL', 'zip'), null)
    assert.equal(parseShaderSettingsVersion('BSL_v10.1.1.zip.bak.txt', 'BSL'), null)
    assert.equal(parseShaderVersion('ComplementaryUnbound_r5.6.1.zip', 'BSL'), null)
    assert.deepEqual(parseShaderSettingsVersion('BSL_v8.2.09.zip.txt', 'BSL'), [8, 2, 9])
    assert.ok(compareVersionParts([10, 1, 1], [8, 2, 9]) > 0)
  })

  it('selects BSL_v10.1.1.zip over BSL_v8.2.09.zip and ignores junk files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-shader-'))
    try {
      writeFileSync(join(dir, 'BSL_v8.2.09.zip'), 'old')
      writeFileSync(join(dir, 'BSL_v10.1.1.zip'), 'new')
      writeFileSync(join(dir, 'BSL_v12.0.0.zip.txt'), 'AUTO_EXPOSURE=true\n')
      writeFileSync(join(dir, '__rzi_0.708'), 'junk')
      writeFileSync(join(dir, 'SEUS-Renewed-v1.0.1.zip'), 'other')
      assert.equal(findLatestShaderPack(dir, 'BSL'), 'BSL_v10.1.1.zip')
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('tie-breaks equal numeric versions by suffix descending with natural numbers', () => {
    const dirA = mkdtempSync(join(tmpdir(), 'e2ee-shader-suffix-a-'))
    const dirB = mkdtempSync(join(tmpdir(), 'e2ee-shader-suffix-b-'))
    try {
      writeFileSync(join(dirA, 'BSL_v10.1.1.zip'), 'base')
      writeFileSync(join(dirA, 'BSL_v10.1.1a.zip'), 'a')
      writeFileSync(join(dirA, 'BSL_v10.1.1b.zip'), 'b')
      assert.equal(findLatestShaderPack(dirA, 'BSL'), 'BSL_v10.1.1b.zip')

      writeFileSync(join(dirB, 'BSL_v10.1.1_rev.2.zip'), 'r2')
      writeFileSync(join(dirB, 'BSL_v10.1.1_rev.10.zip'), 'r10')
      assert.equal(findLatestShaderPack(dirB, 'BSL'), 'BSL_v10.1.1_rev.10.zip')
    }
    finally {
      rmSync(dirA, { recursive: true, force: true })
      rmSync(dirB, { recursive: true, force: true })
    }
  })

  it('supports unpacked shaderpack directories and prefers them over matching zips', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-shader-dir-'))
    try {
      writeFileSync(join(dir, 'BSL_v10.1.1.zip'), 'zip')
      mkdirSync(join(dir, 'BSL_v10.1.1.zip.old'))
      mkdirSync(join(dir, 'BSL_v10.1.1'))
      assert.equal(findLatestShaderPack(dir, 'BSL'), 'BSL_v10.1.1')
      mkdirSync(join(dir, 'BSL_v10.2.0'))
      assert.equal(findLatestShaderPack(dir, 'BSL'), 'BSL_v10.2.0')
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('throws when no matching shaderpack exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-shader-empty-'))
    try {
      assert.throws(() => findLatestShaderPack(dir, 'BSL'), /No shader pack matching family "BSL"/)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('shader settings migration', () => {
  it('migrates verbatim from the highest-versioned settings file when target is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-migrate-'))
    try {
      const v10Content = '#header\nAUTO_EXPOSURE=true\nDOF=true\nshadowDistance=1024.0\n'
      writeFileSync(join(dir, 'BSL_v8.2.09.zip.txt'), 'AUTO_EXPOSURE=false\nBLOOM=false\n')
      writeFileSync(join(dir, 'BSL_v10.1.1.zip.txt'), v10Content)

      const dryRes = migrateShaderSettings(dir, 'BSL', 'BSL_v10.2.0.zip', true)
      assert.equal(dryRes.migrated, true)
      assert.equal(dryRes.status, 'migrated')
      assert.equal(dryRes.source, 'BSL_v10.1.1.zip.txt')
      assert.throws(() => readFileSync(join(dir, 'BSL_v10.2.0.zip.txt'), 'utf8'))

      const realRes = migrateShaderSettings(dir, 'BSL', 'BSL_v10.2.0.zip', false)
      assert.equal(realRes.migrated, true)
      assert.equal(realRes.status, 'migrated')
      assert.equal(readFileSync(join(dir, 'BSL_v10.2.0.zip.txt'), 'utf8'), v10Content)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('preserves an existing non-empty target settings file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-migrate-keep-'))
    try {
      writeFileSync(join(dir, 'BSL_v8.2.09.zip.txt'), 'BLOOM=false\n')
      writeFileSync(join(dir, 'BSL_v10.1.1.zip.txt'), 'DOF=true\n')
      const res = migrateShaderSettings(dir, 'BSL', 'BSL_v10.1.1.zip', false)
      assert.equal(res.migrated, false)
      assert.equal(res.status, 'kept')
      assert.equal(readFileSync(join(dir, 'BSL_v10.1.1.zip.txt'), 'utf8'), 'DOF=true\n')
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('ignores backup settings files and reports status none when nothing can migrate', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2ee-migrate-none-'))
    try {
      writeFileSync(join(dir, 'BSL_v10.1.1.zip.bak.txt'), 'DOF=false\n')
      const res = migrateShaderSettings(dir, 'BSL', 'BSL_v10.2.0.zip', false)
      assert.equal(res.migrated, false)
      assert.equal(res.status, 'none')
      assert.equal(res.source, null)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('reversible options overrides', () => {
  it('saves, stays idempotent across repeated applies, and restores on switch back', () => {
    const initial = 'fov:0.0\r\nrenderDistance:6\r\nguiScale:3\r\n'
    const first = applyReversibleKvOptions(initial, { renderDistance: '64', newKey: '1' }, {}, ':')
    assert.equal(first.text, 'fov:0.0\r\nrenderDistance:64\r\nguiScale:3\r\nnewKey:1\r\n')
    assert.deepEqual(first.saved, { renderDistance: '6', newKey: null })

    const second = applyReversibleKvOptions(first.text, { renderDistance: '64', newKey: '1' }, first.saved, ':')
    assert.equal(second.text, first.text)
    assert.deepEqual(second.saved, { renderDistance: '6', newKey: null })
    assert.deepEqual(second.changedKeys, [])

    const restored = applyReversibleKvOptions(second.text, undefined, second.saved, ':')
    assert.equal(restored.text, initial)
    assert.deepEqual(restored.saved, {})
  })

  it('updates shaderPack with = separator while preserving line endings', () => {
    const res = setKvOption('antialiasingLevel=4\r\nshaderPack=Old.zip\r\n', 'shaderPack', 'BSL_$1_test.zip', '=')
    assert.equal(res.text, 'antialiasingLevel=4\r\nshaderPack=BSL_$1_test.zip\r\n')
    assert.equal(res.previousValue, 'Old.zip')
  })
})
