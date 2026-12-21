/**
 * Unified-diff helpers for ZenScript auto-format suggestions.
 */

import { createHash } from 'node:crypto'

export interface Hunk {
  oldStart: number
  oldCount: number
  newStart: number
  body    : string[]
}

export interface FileDiff {
  path : string
  hunks: Hunk[]
}

export interface Run {
  path    : string
  oldLines: string[]
  newLines: string[]
  oldStart: number
  oldEnd  : number
  hash    : string
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

export function runHash(path: string, oldLines: string[], newLines: string[]): string {
  const trimTail = (lines: string[]) => lines.map(l => l.replace(/\r$/, '')).join('\n').replace(/\n+$/, '')
  return createHash('sha256')
    .update(`${path}\0${trimTail(oldLines)}\0${trimTail(newLines)}`)
    .digest('hex')
    .slice(0, 16)
}

function gitDiffPath(line: string): string {
  const rest = line.slice('diff --git '.length)
  const quoted = /^"a\/((?:[^"\\]|\\.)*)" "b\/((?:[^"\\]|\\.)*)"$/.exec(rest)
  if (quoted) return unescapeGitPath(quoted[2])

  const marker = ' b/'
  const splitIdx = rest.lastIndexOf(marker)
  if (splitIdx !== -1 && rest.startsWith('a/')) {
    return rest.slice(splitIdx + marker.length)
  }

  return rest.slice(Math.floor(rest.length / 2)).trim().replace(/^b\//, '')
}

function unescapeGitPath(value: string): string {
  const bytes: number[] = []
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) {
      const octal = value.slice(i + 1, i + 4)
      if (/^[0-7]{3}$/.test(octal)) {
        bytes.push(Number.parseInt(octal, 8))
        i += 3
        continue
      }
      const next = value[i + 1]
      bytes.push(next === 't' ? 9 : next === 'n' ? 10 : next.charCodeAt(0))
      i++
      continue
    }
    bytes.push(...Buffer.from(value[i], 'utf8'))
  }
  return Buffer.from(bytes).toString('utf8')
}

export function parseDiff(diffText: string): FileDiff[] {
  const files: FileDiff[] = []
  let file: FileDiff | undefined
  let hunk: Hunk | undefined

  const lines = diffText.split('\n')
  if (lines.at(-1) === '') lines.pop()

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      file = { path: gitDiffPath(line), hunks: [] }
      hunk = undefined
      files.push(file)
      continue
    }

    const hunkMatch = HUNK_RE.exec(line)
    if (hunkMatch) {
      if (!file) {
        file = { path: '', hunks: [] }
        files.push(file)
      }
      hunk = {
        oldStart: Number(hunkMatch[1]),
        oldCount: hunkMatch[2] === undefined ? 1 : Number(hunkMatch[2]),
        newStart: Number(hunkMatch[3]),
        body    : [],
      }
      file.hunks.push(hunk)
      continue
    }
    if (!file || !hunk) continue

    if (line === '') hunk.body.push(' ')
    else if (/^[ +\-\\]/.test(line)) hunk.body.push(line)
  }

  return files.filter(f => f.hunks.length > 0)
}

interface Span {
  start   : number
  end     : number
  oldLines: string[]
  newLines: string[]
  oldStart: number
  oldEnd  : number
}

function hunkSpans(hunk: Hunk): Span[] {
  const spans: Span[] = []
  let oldLine = hunk.oldStart

  for (let i = 0; i < hunk.body.length;) {
    const mark = hunk.body[i][0]
    if (mark !== '-' && mark !== '+') {
      if (mark === ' ') oldLine++
      i++
      continue
    }

    let end = i
    while (end < hunk.body.length && '-+\\'.includes(hunk.body[end][0])) end++

    const slice = hunk.body.slice(i, end)
    const oldLines = slice.filter(l => l.startsWith('-')).map(l => l.slice(1))
    const newLines = slice.filter(l => l.startsWith('+')).map(l => l.slice(1))
    spans.push({
      start   : i,
      end,
      oldLines,
      newLines,
      oldStart: oldLine,
      oldEnd  : oldLine + Math.max(oldLines.length, 1) - 1,
    })
    oldLine += oldLines.length
    i = end
  }
  return spans
}

function toRun(file: FileDiff, span: Span): Run {
  return {
    path    : file.path,
    oldLines: span.oldLines,
    newLines: span.newLines,
    oldStart: span.oldStart,
    oldEnd  : span.oldEnd,
    hash    : runHash(file.path, span.oldLines, span.newLines),
  }
}

export function collectRuns(file: FileDiff): Run[] {
  return file.hunks.flatMap(hunk => hunkSpans(hunk).map(span => toRun(file, span)))
}

export function rebuildFile(
  file    : FileDiff,
  original: string[],
  keep    : (run: Run) => boolean
): string[] {
  const out: string[] = []
  let cursor = 0

  for (const hunk of file.hunks) {
    const hunkIndex = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1
    out.push(...original.slice(cursor, hunkIndex))
    cursor = hunkIndex

    let index = 0
    for (const span of hunkSpans(hunk)) {
      for (; index < span.start; index++) {
        if (hunk.body[index].startsWith(' ')) out.push(original[cursor++])
      }
      out.push(...(keep(toRun(file, span)) ? span.newLines : span.oldLines))
      cursor += span.oldLines.length
      index = span.end
    }
    for (; index < hunk.body.length; index++) {
      if (hunk.body[index].startsWith(' ')) out.push(original[cursor++])
    }
  }

  out.push(...original.slice(cursor))
  return out
}

export function addedLines(patch: string): Set<number> {
  const lines = new Set<number>()
  for (const file of parseDiff(patch)) {
    for (const hunk of file.hunks) {
      let newLine = hunk.newStart
      for (const line of hunk.body) {
        if (line.startsWith('+')) lines.add(newLine++)
        else if (line.startsWith(' ')) newLine++
      }
    }
  }
  return lines
}
