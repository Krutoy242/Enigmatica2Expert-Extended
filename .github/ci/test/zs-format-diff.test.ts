import { describe, expect, it } from 'vitest'
import {
  addedLines,
  collectRuns,
  parseDiff,
  rebuildFile,
  runHash,
} from '../src/zs-format-diff.ts'

describe('zs-format-diff', () => {
  it('parses quoted and space-containing paths safely', () => {
    const diff = [
      'diff --git "a/scripts/my folder/test.zs" "b/scripts/my folder/test.zs"',
      '--- "a/scripts/my folder/test.zs"',
      '+++ "b/scripts/my folder/test.zs"',
      '@@ -1 +1 @@',
      '-var x=1;',
      '+var x = 1;',
    ].join('\n')

    const files = parseDiff(diff)
    expect(files).toHaveLength(1)
    expect(files[0].path).toBe('scripts/my folder/test.zs')
    expect(collectRuns(files[0])[0].newLines).toEqual(['var x = 1;'])
  })

  it('clamps pure insertion hunks on empty files without negative slicing', () => {
    const diff = [
      'diff --git a/scripts/new.zs b/scripts/new.zs',
      '@@ -0,0 +1,2 @@',
      '+var a = 1;',
      '+var b = 2;',
    ].join('\n')

    const [file] = parseDiff(diff)
    const rebuilt = rebuildFile(file, [], () => true)
    expect(rebuilt).toEqual(['var a = 1;', 'var b = 2;'])
  })

  it('handles zero-context insertion hunks after non-zero lines', () => {
    const diff = [
      'diff --git a/scripts/a.zs b/scripts/a.zs',
      '@@ -2,0 +3,1 @@',
      '+var c = 3;',
    ].join('\n')

    const [file] = parseDiff(diff)
    const rebuilt = rebuildFile(file, ['var a = 1;', 'var b = 2;', 'var d = 4;'], () => true)
    expect(rebuilt).toEqual(['var a = 1;', 'var b = 2;', 'var c = 3;', 'var d = 4;'])
  })

  it('decodes multi-byte UTF-8 octal escapes in quoted git paths', () => {
    const diff = [
      'diff --git "a/scripts/\\303\\251.zs" "b/scripts/\\303\\251.zs"',
      '@@ -1 +1 @@',
      '-x=1;',
      '+x = 1;',
    ].join('\n')

    const [file] = parseDiff(diff)
    expect(file.path).toBe('scripts/é.zs')
  })

  it('normalizes CRLF endings in runHash and keeps old lines distinct', () => {
    const h1 = runHash('scripts/a.zs', ['x=1;'], ['x = 1;'])
    const h1Crlf = runHash('scripts/a.zs', ['x=1;\r'], ['x = 1;\r'])
    const h2 = runHash('scripts/a.zs', ['x =1;'], ['x = 1;'])
    expect(h1).toBe(h1Crlf)
    expect(h1).not.toBe(h2)
  })

  it('extracts added line numbers from per-file patch', () => {
    const patch = '@@ -2,2 +2,3 @@\n keep\n-old\n+new1\n+new2\n'
    expect([...addedLines(patch)]).toEqual([3, 4])
  })
})
