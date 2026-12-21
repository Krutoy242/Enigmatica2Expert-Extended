import { describe, expect, it } from 'vitest'
import { markdownToCurseForgeHtml } from '../src/curseforge-html.ts'

describe('curseforge-html', () => {
  it('converts jsdelivr mc-icons and preserves non-icon images without src crashes', () => {
    const md = [
      '![](/dank/null)',
      '![](https://cdn.jsdelivr.net/gh/Krutoy242/mc-icons@master/i/danknull/dank_null_0__0.png "/dank/null")',
      '<img src="https://i.imgur.com/example.png" align="right">',
      '<img alt="no-src">',
    ].join('\n\n')

    const html = markdownToCurseForgeHtml(md)
    expect(html).toContain('📦[/dank/null]')
    expect(html).toContain('https://i.imgur.com/example.png')
    expect(html).toContain('alt="no-src"')
  })

  it('unwraps every details block independently and keeps summary bold', () => {
    const md = [
      '<details><summary>Mod A</summary><p>Fixed crash A</p></details>',
      '<details><summary>Mod B</summary><p>Fixed crash B</p></details>',
    ].join('\n')

    const html = markdownToCurseForgeHtml(md)
    expect(html).not.toContain('<details')
    expect(html).not.toContain('<summary')
    expect(html).toContain('<strong>Mod A</strong>')
    expect(html).toContain('Fixed crash A')
    expect(html).toContain('<strong>Mod B</strong>')
    expect(html).toContain('Fixed crash B')
  })

  it('styles h3 bold + underlined and expands colspan without corrupting rowspan', () => {
    const md = [
      '### 🟢 Added Mods',
      '',
      '<table><tr><th colspan="2">Name</th><th rowspan="2">Reason</th></tr>',
      '<tr><td>A</td><td>B</td></tr></table>',
      '',
      'Icon | Summary | Reason',
      '----:|:--------|:-------',
      '<img src="https://media.forgecdn.net/x.png"> | **Foo** <sup><sub>foo.jar</sub></sup><br><nobr>`1.0`</nobr> | Needed',
    ].join('\n')

    const html = markdownToCurseForgeHtml(md)
    expect(html).toContain('<span style="text-decoration: underline;"><strong>🟢 Added Mods</strong></span>')
    expect(html).not.toContain('colspan=')
    expect(html).not.toContain('rowspan=')
    expect(html).not.toContain('<sup>')
    expect(html).not.toContain('<nobr>')
    expect(html).toContain('<th></th>')
    expect(html).toContain('&nbsp;<strong>Foo</strong>')
  })
})
