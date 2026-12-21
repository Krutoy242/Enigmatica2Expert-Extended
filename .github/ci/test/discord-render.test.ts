import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import {
  capSections,
  formatSliceName,
  planSlices,
  renderSectionHtml,
  sliceHeights,
  splitSections,
} from '../src/discord-render.ts'

const require = createRequire(import.meta.url)

describe('discord-render', () => {
  it('splits changelog on top-level h2 headings', () => {
    const md = '## A\nline 1\n\n### Sub\nline 2\n\n## B\nline 3\n'
    const parts = splitSections(md)
    expect(parts).toHaveLength(2)
    expect(parts[0]).toContain('## A')
    expect(parts[0]).toContain('### Sub')
    expect(parts[1]).toContain('## B')
  })

  it('keeps standard 3-section release compact', () => {
    const plans = planSlices([1200, 1900, 2200])
    expect(plans.map(p => p.length)).toEqual([1, 1, 1])
  })

  it('merges sections beyond attachment cap', () => {
    const sections = Array.from({ length: 12 }, (_, i) => `## S${i}`)
    const capped = capSections(sections, 10)
    expect(capped).toHaveLength(10)
    expect(capped[9]).toContain('## S9')
    expect(capped[9]).toContain('## S11')
  })

  it('drops sections containing only details or horizontal rules', () => {
    const md = '<details><summary>hidden</summary>x</details>\n\n---\n\n## Real\nContent\n'
    const parts = splitSections(md)
    expect(parts).toHaveLength(1)
    expect(parts[0]).toContain('## Real')
  })

  it('balances multi-slice cuts near equal heights snapped to block boundaries', () => {
    const rects = sliceHeights(3354, 2400, [1000, 1650, 2300, 3000])
    expect(rects).toEqual([
      { y: 0, height: 1650 },
      { y: 1650, height: 1704 },
    ])
    expect(sliceHeights(3600, 2400, [900, 1900, 3000])).toEqual([
      { y: 0, height: 1900 },
      { y: 1900, height: 1700 },
    ])
    expect(sliceHeights(4000, 2400, [100, 2100, 3900])).toEqual([
      { y: 0, height: 2100 },
      { y: 2100, height: 1900 },
    ])
    expect(sliceHeights(11000, 10666, [200])).toEqual([
      { y: 0, height: 10666 },
      { y: 10666, height: 334 },
    ])
  })

  it('slices tall sections and stays within Discord 10-file cap', () => {
    const plans = planSlices([3200, 2400, 24000])
    const total = plans.reduce((sum, p) => sum + p.length, 0)
    expect(total).toBeLessThanOrEqual(10)
    expect(plans[2].length).toBeGreaterThan(1)
  })

  it('covers full height in contiguous rectangles', () => {
    const rects = sliceHeights(12500, 6000)
    expect(rects).toEqual([
      { y: 0, height: 6000 },
      { y: 6000, height: 6000 },
      { y: 12000, height: 500 },
    ])
  })

  it('zero-pads slice filenames for lexicographic sort', () => {
    expect(formatSliceName(0)).toBe('changelog_part_00.png')
    expect(formatSliceName(2) < formatSliceName(10)).toBe(true)
  })

  it('renders GitHub Dark HTML with markdown-body and table styling', () => {
    const css = readFileSync(require.resolve('github-markdown-css/github-markdown-dark.css'), 'utf8')
    const html = renderSectionHtml(
      '## Mods changes\n\n![](https://cdn.jsdelivr.net/gh/Krutoy242/mc-icons@master/i/minecraft/apple__0.png "Apple")\n\nA | B\n---|---\n1 | 2\n',
      css
    )
    expect(html).toContain('data-color-mode="dark"')
    expect(html).toContain('mc-icon-chip')
    expect(html).toContain('Apple')
    expect(html).toContain('display: flow-root list-item')
    expect(html).toContain('<table>')
    expect(html).toContain('<th>A</th>')
  })
})
