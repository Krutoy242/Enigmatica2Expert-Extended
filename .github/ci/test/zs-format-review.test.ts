import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildSummary,
  extractOldLines,
  extractSuggestion,
  isTargetZsFile,
  safePath,
} from '../src/zs-format-review.ts'

describe('zs-format-review', () => {
  it('extracts multi-line and empty deletion suggestion blocks', () => {
    const body = 'note\r\n```suggestion\r\nvar a = 1;\r\nvar b = 2;\r\n```\r\n'
    expect(extractSuggestion(body)).toEqual(['var a = 1;', 'var b = 2;'])
    expect(extractSuggestion('```suggestion\n```')).toEqual([])
    expect(extractSuggestion('```suggestion\n\n```')).toEqual([''])
    expect(extractSuggestion('```suggestion\n```inner\nvar x = 1;\n```\n')).toEqual(['```inner', 'var x = 1;'])
    expect(extractSuggestion('no suggestion here')).toBeUndefined()
  })

  it('extracts head-side lines from diffHunk ignoring base deletions', () => {
    const hunk = [
      '@@ -1,3 +1,3 @@',
      ' keep',
      '-removed old line',
      '+var a=1;',
      '+var b=2;',
      '\\ No newline at end of file',
    ].join('\n')
    expect(extractOldLines(hunk, 3, 2)).toEqual(['var a=1;', 'var b=2;'])
  })

  it('rejects path traversal outside repository root', () => {
    const root = resolve('.')
    expect(safePath(root, 'scripts/test.zs')).toBe(resolve(root, 'scripts/test.zs'))
    expect(() => safePath(root, '../outside.zs')).toThrow(/outside/)
  })

  it('restricts formatted ZenScript targets to non-craft scripts/', () => {
    expect(isTargetZsFile('scripts/foo.zs')).toBe(true)
    expect(isTargetZsFile('scripts/craft/foo.zs')).toBe(false)
    expect(isTargetZsFile('--flag.zs')).toBe(false)
    expect(isTargetZsFile('other/foo.zs')).toBe(false)
    expect(isTargetZsFile('scripts/../evil.zs')).toBe(false)
  })

  it('uses dynamic fence and heredoc delimiter in summary patches', () => {
    const body = buildSummary({
      mode          : 'summary',
      files         : ['scripts/a.zs'],
      unstable      : [],
      truncatedFiles: 0,
      missingPatches: [],
      suggested     : 26,
      untouched     : 0,
      declined      : 0,
      ledger        : [],
      patch         : '+var s = "```";\nPATCH\n',
    })
    expect(body).toContain('````sh')
    expect(body).toContain("git apply <<'PATCH_'")
  })

  it('preserves trailing spaces and blank context lines in summary patches', () => {
    const patch = '@@ -1,3 +1,3 @@\n-foo  \n+foo\n \n'
    const body = buildSummary({
      mode          : 'summary',
      files         : ['scripts/a.zs'],
      unstable      : [],
      truncatedFiles: 0,
      missingPatches: [],
      suggested     : 26,
      untouched     : 0,
      declined      : 0,
      ledger        : [],
      patch,
    })
    expect(body).toContain('-foo  \n+foo\n \nPATCH')
  })

  it('guards summary comment length when patch exceeds GitHub limit', () => {
    const body = buildSummary({
      mode          : 'summary',
      files         : ['scripts/a.zs'],
      unstable      : [],
      truncatedFiles: 0,
      missingPatches: [],
      suggested     : 30,
      untouched     : 0,
      declined      : 0,
      ledger        : [],
      patch         : 'x'.repeat(70000),
    })
    expect(body.length).toBeLessThan(65536)
    expect(body).toContain('pnpm prettify')
  })
})
