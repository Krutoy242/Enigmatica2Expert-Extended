import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import MarkdownIt from 'markdown-it'
import { afterEach, describe, expect, it } from 'vitest'
import { generateTipsWiki, mcToMd } from '../src/tips-md.ts'

const dirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'e2ee-tips-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('tips-md', () => {
  it('converts Minecraft formatting codes into valid CommonMark', () => {
    const md = new MarkdownIt()
    expect(mcToMd('Use §l§aWrench§r to rotate')).toBe('Use **Wrench** to rotate')
    expect(mcToMd('§aGreen §eYellow§r normal')).toBe('**Green Yellow** normal')
    expect(mcToMd('§eYellow §oitalic§r normal')).toBe('**Yellow *italic*** normal')
    expect(mcToMd('§ePress§lShift§r')).toBe('**Press`Shift`**')
    expect(mcToMd('§oHello§rWorld')).toBe('*Hello*World')
    expect(mcToMd('§lCode§r text')).toBe('`Code` text')
    expect(mcToMd('§mStrike§r')).toBe('~~Strike~~')

    expect(md.renderInline(mcToMd('§ePress§lShift§r'))).toBe('<strong>Press<code>Shift</code></strong>')
    expect(md.renderInline(mcToMd('§oHello§rWorld'))).toBe('<em>Hello</em>World')
    expect(md.renderInline(mcToMd('§eYellow§oitalic§r'))).toBe('<strong>Yellow<em>italic</em></strong>')
    expect(md.renderInline(mcToMd('§aFoo§r §lBar§r'))).toBe('<strong>Foo</strong> <code>Bar</code>')
    expect(md.renderInline(mcToMd('§oOne§r §aTwo§r'))).toBe('<em>One</em> <strong>Two</strong>')
    expect(md.renderInline(mcToMd('§eYellow§o italic§r'))).toBe('<strong>Yellow <em>italic</em></strong>')
    expect(md.renderInline(mcToMd('§e§oitalic §aYellow§r'))).toBe('<strong><em>italic</em> Yellow</strong>')
    expect(md.renderInline(mcToMd('§oitalic §aYellow§r'))).toBe('<em>italic</em> <strong>Yellow</strong>')
    expect(md.renderInline(mcToMd('§e§lBold §aGreen§r'))).toBe('<strong><code>Bold</code> Green</strong>')
  })

  it('disambiguates multiple regions of the same language', () => {
    const langDir = makeTempDir()
    const outDir = makeTempDir()

    writeFileSync(join(langDir, 'pt_br.lang'), 'e2ee.tips.one=Ola\n')
    writeFileSync(join(langDir, 'pt_pt.lang'), 'e2ee.tips.one=Olá\n')

    const result = generateTipsWiki(langDir, outDir)
    expect(result.written).toHaveLength(2)
    expect(existsSync(join(outDir, 'Portuguese (BR).md'))).toBe(true)
    expect(existsSync(join(outDir, 'Portuguese (PT).md'))).toBe(true)
  })

  it('writes wiki pages, removes orphans, and reports accurate counts', () => {
    const langDir = makeTempDir()
    const outDir = makeTempDir()

    writeFileSync(join(langDir, 'en_us.lang'), 'e2ee.tips.one=Hello §aWorld§r\n')
    writeFileSync(join(langDir, 'zz_zz.lang'), 'e2ee.tips.one=Unknown\n')
    writeFileSync(join(outDir, 'Obsolete.md'), '- old\n')

    const result = generateTipsWiki(langDir, outDir)
    expect(result.written).toHaveLength(1)
    expect(result.skipped).toEqual(['zz_zz'])
    expect(result.removed).toHaveLength(1)
    expect(existsSync(join(outDir, 'Obsolete.md'))).toBe(false)
    expect(readFileSync(join(outDir, 'English.md'), 'utf8')).toBe('- Hello **World**\n')
  })

  it('refuses to wipe outDir when no recognized locales exist', () => {
    const langDir = makeTempDir()
    const outDir = makeTempDir()
    writeFileSync(join(langDir, 'zz_zz.lang'), 'e2ee.tips.one=Unknown\n')
    writeFileSync(join(outDir, 'English.md'), '- keep\n')

    expect(() => generateTipsWiki(langDir, outDir)).toThrow(/No recognized/)
    expect(existsSync(join(outDir, 'English.md'))).toBe(true)
  })
})
