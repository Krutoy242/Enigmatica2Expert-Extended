/**
 * Generate wiki Markdown tip pages from Minecraft `.lang` files.
 */

import { globSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { getLangNameFromCode } from 'language-name-map'

const TIP_LINE_RE = /^e2ee\.tips\.[^=]+=(.*)$/gm

interface StyleState {
  obfuscated: boolean
  color     : boolean
  italic    : boolean
  code      : boolean
}

function sameState(a: StyleState, b: StyleState): boolean {
  return a.obfuscated === b.obfuscated
    && a.color === b.color
    && a.italic === b.italic
    && a.code === b.code
}

/**
 * Convert Minecraft `§` formatting codes into valid CommonMark in a single pass.
 * Keeps outer markers open across adjacent style transitions and keeps edge
 * whitespace outside closing emphasis markers.
 */
export function mcToMd(text: string): string {
  const tokens: Array<{ text: string, state: StyleState }> = []
  const state: StyleState = { obfuscated: false, color: false, italic: false, code: false }
  let buf = ''

  const pushBuf = () => {
    if (!buf) return
    tokens.push({ text: buf, state: { ...state } })
    buf = ''
  }

  for (let i = 0; i < text.length; i++) {
    if (text[i] === '§' && i + 1 < text.length) {
      const code = text[i + 1].toLowerCase()
      i++
      const next: StyleState = { ...state }

      if (code === 'r') {
        next.obfuscated = next.color = next.italic = next.code = false
      }
      else if (/^[0-9a-f]$/.test(code)) {
        // Color codes reset all active formatting in Minecraft.
        next.obfuscated = next.italic = next.code = false
        next.color = true
      }
      else if (code === 'k' || code === 'm') {
        next.obfuscated = true
      }
      else if (code === 'l' || code === 'n') {
        next.code = true
      }
      else if (code === 'o') {
        next.italic = true
      }
      else {
        continue
      }

      if (!sameState(next, state)) {
        pushBuf()
        Object.assign(state, next)
      }
      continue
    }
    buf += text[i]
  }
  pushBuf()

  // Emit style transitions while keeping whitespace outside emphasis markers.
  let out = ''
  let active: StyleState = { obfuscated: false, color: false, italic: false, code: false }
  const order: Array<keyof StyleState> = ['obfuscated', 'color', 'italic', 'code']
  const marker: Record<keyof StyleState, string> = {
    obfuscated: '~~',
    color     : '**',
    italic    : '*',
    code      : '`',
  }

  const transitionTo = (target: StyleState) => {
    let diverge = order.length
    for (let k = 0; k < order.length; k++) {
      if (active[order[k]] !== target[order[k]]) {
        diverge = k
        break
      }
    }
    for (let k = order.length - 1; k >= diverge; k--) {
      if (active[order[k]]) out += marker[order[k]]
    }
    for (let k = diverge; k < order.length; k++) {
      if (target[order[k]]) out += marker[order[k]]
    }
    active = { ...target }
  }

  const none: StyleState = { obfuscated: false, color: false, italic: false, code: false }
  const commonPrefix = (a: StyleState, b: StyleState): StyleState => {
    const kept: StyleState = { ...none }
    for (const key of order) {
      if (a[key] !== b[key]) break
      kept[key] = a[key]
    }
    return kept
  }
  const sharedAcrossWhitespace = (cur: StyleState, startIdx: number): StyleState => {
    let kept = { ...cur }
    for (let j = startIdx; j < tokens.length; j++) {
      kept = commonPrefix(kept, tokens[j].state)
      if (tokens[j].text.trim().length > 0) return kept
    }
    return { ...none }
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(tok.text)!
    const [, lead, core, trail] = match

    if (!core) {
      transitionTo(sharedAcrossWhitespace(active, i))
      out += tok.text
      continue
    }

    if (lead) {
      transitionTo(commonPrefix(active, tok.state))
      out += lead
      transitionTo(tok.state)
    }
    else {
      transitionTo(tok.state)
    }

    out += core

    if (trail) {
      transitionTo(sharedAcrossWhitespace(active, i + 1))
      out += trail
    }
  }

  transitionTo(none)
  return out
}

export interface GenerateResult {
  written: string[]
  removed: string[]
  skipped: string[]
}

export function generateTipsWiki(langDir: string, outDir: string): GenerateResult {
  const langFiles = globSync('*_*.lang', { cwd: langDir }).sort()
  if (langFiles.length === 0) {
    throw new Error(`No .lang files found in ${langDir}`)
  }

  const entries: Array<{ relFile: string, langCode: string, region: string, langName: string }> = []
  const skipped: string[] = []
  const counts = new Map<string, number>()

  for (const relFile of langFiles) {
    const langCode = parse(relFile).name
    const [baseCode, region = ''] = langCode.split('_')
    const langName = getLangNameFromCode(baseCode)?.name
    if (!langName) {
      skipped.push(langCode)
      process.stderr.write(`Unknown language code: ${langCode}\n`)
      continue
    }
    counts.set(langName, (counts.get(langName) ?? 0) + 1)
    entries.push({ relFile, langCode, region, langName })
  }

  if (entries.length === 0) {
    throw new Error(`No recognized .lang files found in ${langDir}`)
  }

  mkdirSync(outDir, { recursive: true })
  const written: string[] = []
  const expectedFiles = new Set<string>()

  for (const entry of entries) {
    const content = readFileSync(join(langDir, entry.relFile), 'utf8').replace(/\r\n/g, '\n')
    const lines = Array.from(content.matchAll(TIP_LINE_RE), m => `- ${mcToMd(m[1])}`)
    const suffix = (counts.get(entry.langName) ?? 0) > 1 && entry.region
      ? ` (${entry.region.toUpperCase()})`
      : ''
    const fileName = `${entry.langName}${suffix}.md`
    const outPath = join(outDir, fileName)
    writeFileSync(outPath, `${lines.join('\n')}\n`)
    expectedFiles.add(fileName)
    written.push(outPath)
  }

  const removed: string[] = []
  for (const existing of readdirSync(outDir)) {
    if (existing.endsWith('.md') && !expectedFiles.has(existing)) {
      const target = join(outDir, existing)
      rmSync(target)
      removed.push(target)
    }
  }

  return { written, removed, skipped }
}

function main(): void {
  const langDir = process.argv[2] ?? 'resources/tips/lang'
  const outDir = process.argv[3] ?? 'Enigmatica2Expert-Extended.wiki/Tips'
  const result = generateTipsWiki(langDir, outDir)
  process.stdout.write(
    `Written ${result.written.length} file(s), removed ${result.removed.length}, skipped ${result.skipped.length}\n`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
