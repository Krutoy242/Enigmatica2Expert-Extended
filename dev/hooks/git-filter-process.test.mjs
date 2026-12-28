import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { describe, it } from 'node:test'
import { applyFilter } from './git-filter-process.mjs'

function clean(path, text) {
  return applyFilter('clean', path, Buffer.from(text, 'utf8')).toString('utf8')
}

function smudge(path, text) {
  return applyFilter('smudge', path, Buffer.from(text, 'utf8')).toString('utf8')
}

describe('cleanEnderIo filter', () => {
  const path = 'config/enderio/enderio.cfg'

  it('normalizes optifineConfirmed, scoped Infinity Powder default, and recipeButtonInMachineGuis default comment', () => {
    const cases = [
      ['    S:optifineConfirmed=2428524352', '    S:optifineConfirmed=0'],
      [
        '        # In which dimensions (numeric IDs) should Infinity Powder making be allowed? This is ignored if enableInAllDimensions is enabled. (synced from server) [range: -2147483648 ~ 2147483647, default: [I@2200065b]]',
        '        # In which dimensions (numeric IDs) should Infinity Powder making be allowed? This is ignored if enableInAllDimensions is enabled. (synced from server) [range: -2147483648 ~ 2147483647, default: [0]]',
      ],
      [
        '        # In which dimensions (numeric IDs) should Infinity Powder making be allowed? This is ignored if enableInAllDimensions is enabled. (synced from server) [range: -2147483648 ~ 2147483647, default: [I@00000000]',
        '        # In which dimensions (numeric IDs) should Infinity Powder making be allowed? This is ignored if enableInAllDimensions is enabled. (synced from server) [range: -2147483648 ~ 2147483647, default: [0]]',
      ],
      [
        '        # In which dimensions (numeric IDs) should Infinity Powder making be allowed? This is ignored if enableInAllDimensions is enabled. (synced from server) [range: -2147483648 ~ 2147483647, default: [0]]',
        '        # In which dimensions (numeric IDs) should Infinity Powder making be allowed? This is ignored if enableInAllDimensions is enabled. (synced from server) [range: -2147483648 ~ 2147483647, default: [0]]',
      ],
      [
        '    # Should the JEI recipe button in the machine GUIs use the vanilla icon? [default: false]',
        '    # Should the JEI recipe button in the machine GUIs use the vanilla icon? [default: true]',
      ],
      [
        '    # Should the JEI recipe button in the machine GUIs use the vanilla icon? [default: true]',
        '    # Should the JEI recipe button in the machine GUIs use the vanilla icon? [default: true]',
      ],
    ]

    for (const [input, expected] of cases) {
      const actual = clean(path, input)
      assert.equal(actual, expected)
      assert.equal(clean(path, actual), expected)
    }
  })

  it('leaves unrelated default: [0]] and block list comments untouched', () => {
    const unrelated = [
      '    # Some other int array option [range: 0 ~ 10, default: [0]]',
      '    # Another option [default: [0]',
      '    # Blocks that cannot be blinked through. (synced from server) [default: [Thaumcraft:blockWarded]]',
    ]
    for (const line of unrelated) {
      assert.equal(clean(path, line), line)
    }
  })
})

describe('Universal Tweaks occlusion culling filter', () => {
  const path = 'config/Universal Tweaks - Bugfixes.cfg'

  it('normalizes Occlusion Culling Threshold to 256 on clean and preserves on smudge', () => {
    for (const val of ['4097', '-1', '256', '0']) {
      const input = `        I:"Occlusion Culling Threshold"=${val}\n`
      const expected = '        I:"Occlusion Culling Threshold"=256\n'
      const actual = clean(path, input)
      assert.equal(actual, expected)
      assert.equal(clean(path, actual), expected)
      assert.equal(smudge(path, input), input)
    }
  })
})
