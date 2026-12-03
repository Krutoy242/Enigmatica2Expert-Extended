/**
 * @file Validate and safely autofix `resources/ftbquests/lang/*.lang`.
 *
 * Triggered automatically by the `pre-commit` hook (see `.husky/pre-commit`)
 * whenever any `resources/ftbquests/lang/*.lang` file is staged. Can also be
 * run manually via `pnpm ftbq:lang` (fix + check) or `tsx dev/hooks/ftbq-lang.ts`
 * (check-only).
 *
 * NOTE: Intentionally self-contained (does not import `@mctools/utils`, which
 * is bundled-only and not listed in root `package.json`).
 *
 * Safe autofixes (`--fix`):
 *  - Drop UTF-8 BOM, normalize line endings to LF, ensure `#PARSE_ESCAPES` header
 *    and single trailing newline
 *  - Replace NBSP (`\u00A0`) with ASCII space
 *  - Strip zero-width/bidi characters (`[\u200B-\u200F\u2028-\u202F\u2060\uFEFF]`)
 *  - Strip trailing spaces and tabs on every line
 *  - Lowercase uppercase Minecraft formatting codes (`§[A-FKLMNOR]` → `§[a-fklmnor]`)
 *  - For non-UI keys (`!modUiKeyRegex`), double odd-length `%` runs (`%` → `%%`, `%%%` → `%%%%`)
 *
 * Hard errors (always fail, never blindly rewritten):
 *  - Malformed lines without `=` or with an empty key, duplicate keys
 *  - Remaining invalid `§` codes (`§([^0-9a-fklmnor]|$)`)
 *  - Invalid backslash escapes (anything other than `\n`, `\\`, `\uXXXX`) or trailing `\`
 *  - Non-specifier odd `%` runs in mod-UI keys (`modUiKeyRegex`)
 *  - Embedded `\t` or `\uFFFD` replacement character
 *  - Redundant/dead formatting sequences (`§[0-9a-f]§[0-9a-f]`, `§[0-9a-fk-o]§r`, `§[k-o]§[0-9a-f]`, `§r§r`)
 *  - Cross-locale vs `en_us.lang`: `{key}` placeholder set mismatch; `§0` absent in `en_us`
 *
 * Warnings (non-fatal):
 *  - Keys present in `en_us.lang` that are missing from another locale
 *  - Extra non-UI keys absent from `en_us.lang`
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import process from 'node:process'
import { consola } from 'consola'
import { globSync } from 'tinyglobby'

const LANG_GLOB = 'resources/ftbquests/lang/*.lang'
const SOURCE_FILE = 'en_us.lang'
const HEADER = '#PARSE_ESCAPES'

/** Keep in sync with `modUiKeyRegex` in `mc-tools/scripts/ftbq_cleanup.ts`. */
const MOD_UI_KEY_REGEX = /^(?:(?:tile|item|itemGroup|sidebar_button|jei|commands|key)\.)?ftbquests(?:\.|$)/

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u2028-\u202F\u2060\uFEFF]/g
const TRAILING_WS_REGEX = /[ \t]+$/
const UPPER_SECTION_REGEX = /§([A-FK-OR])/g
const INVALID_SECTION_REGEX = /§(?:[^0-9a-fk-or]|$)/g
const DEAD_OR_STACKED_REGEX = /§[0-9a-f]§[0-9a-f]|§[0-9a-fk-o]§r|§[k-o]§[0-9a-f]|§r§r/g
const FORMAT_SPEC_PREFIX_REGEX = /^%(?:\d+\$)?[-+#0,(]*(?:[1-9]\d*)?(?:\.\d+)?(?:[A-CEGHSXa-hnosx]|[tT][A-DFHIL-NQ-TYZa-ehj-mprsyz])/
const PLACEHOLDER_REGEX = /\{([^{}]+)\}/g

interface Entry {
  line : number
  key  : string
  value: string
}

interface ParsedFile {
  path   : string
  name   : string
  entries: Map<string, Entry>
  errors : string[]
  fixes  : number
}

function escapeOddPercent(value: string): string {
  return value.replace(/%+/g, match => match.length % 2 === 1 ? `${match}%` : match)
}

function findInvalidBackslashes(value: string): string[] {
  const bad: string[] = []
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== '\\') continue
    const next = value[i + 1]
    if (next === 'n' || next === '\\') {
      i++
      continue
    }
    if (next === 'u' && /^[0-9a-f]{4}$/i.test(value.slice(i + 2, i + 6))) {
      i += 5
      continue
    }
    bad.push(next === undefined ? '\\<EOL>' : `\\${next}`)
    if (next !== undefined) i++
  }
  return bad
}

function extractPlaceholders(value: string): string[] {
  return Array.from(value.matchAll(PLACEHOLDER_REGEX), m => m[1]).sort()
}

function snippet(text: string, index: number, len = 1): string {
  const start = Math.max(0, index - 12)
  const end = Math.min(text.length, index + len + 18)
  return JSON.stringify(text.slice(start, end))
}

function processFile(filePath: string, fix: boolean): ParsedFile {
  const name = basename(filePath)
  const raw = readFileSync(filePath, 'utf8')
  const errors: string[] = []
  let fixes = 0

  let content = raw
  if (fix) {
    const noBom = content.replace(/^\uFEFF/, '')
    if (noBom !== content) {
      content = noBom
      fixes++
    }
    const lf = content.replace(/\r\n?/g, '\n')
    if (lf !== content) {
      content = lf
      fixes++
    }
  }
  else {
    if (raw.startsWith('\uFEFF'))
      errors.push(`${filePath}:1: unexpected UTF-8 BOM`)
    if (raw.includes('\r'))
      errors.push(`${filePath}:1: CRLF/CR line endings (expected LF)`)
  }

  // Drop trailing newlines before splitting so extra blank lines are normalized/flagged.
  const hadTrailingNewline = content.endsWith('\n')
  const body = hadTrailingNewline ? content.slice(0, -1) : content
  const trimmedBody = body.replace(/\n+$/, '')
  if (!hadTrailingNewline || trimmedBody !== body) {
    if (fix)
      fixes++
    else
      errors.push(`${filePath}: expected a single trailing newline`)
  }

  const lines = (fix ? trimmedBody : body).split('\n')

  if (lines[0] !== HEADER) {
    if (fix && lines[0]?.trim() === HEADER) {
      lines[0] = HEADER
      fixes++
    }
    else if (fix) {
      lines.unshift(HEADER)
      fixes++
    }
    else {
      errors.push(`${filePath}:1: missing ${HEADER} header`)
    }
  }

  const entries = new Map<string, Entry>()

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    let line = lines[i]
    if (!line) continue
    if (line.startsWith('#')) {
      if (fix) {
        const cleanedComment = line
          .replace(/\u00A0/g, ' ')
          .replace(ZERO_WIDTH_REGEX, '')
          .replace(TRAILING_WS_REGEX, '')
        if (cleanedComment !== line) {
          lines[i] = cleanedComment
          fixes++
        }
      }
      else if (TRAILING_WS_REGEX.test(line) || /\u00A0/.test(line) || ZERO_WIDTH_REGEX.test(line)) {
        ZERO_WIDTH_REGEX.lastIndex = 0
        errors.push(`${filePath}:${lineNo}: comment line contains trailing whitespace, NBSP, or zero-width character`)
      }
      continue
    }

    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0) {
      errors.push(`${filePath}:${lineNo}: malformed line without key before "=": ${JSON.stringify(line.slice(0, 80))}`)
      continue
    }

    const key = line.slice(0, eqIndex)
    let value = line.slice(eqIndex + 1)

    if (/[\s\u200B-\u200F\u202A-\u202E\u2060\uFFFD]/.test(key)) {
      errors.push(`${filePath}:${lineNo}: key ${JSON.stringify(key)} contains whitespace or invisible/invalid character`)
    }

    if (fix) {
      const cleaned = value
        .replace(/\u00A0/g, ' ')
        .replace(ZERO_WIDTH_REGEX, '')
        .replace(TRAILING_WS_REGEX, '')
        .replace(UPPER_SECTION_REGEX, (_, ch: string) => `§${ch.toLowerCase()}`)
      if (cleaned !== value) {
        value = cleaned
        fixes++
      }

      if (!MOD_UI_KEY_REGEX.test(key)) {
        const escaped = escapeOddPercent(value)
        if (escaped !== value) {
          value = escaped
          fixes++
        }
      }

      line = `${key}=${value}`
      lines[i] = line
    }
    else {
      if (/\u00A0/.test(value))
        errors.push(`${filePath}:${lineNo}: ${key}: contains non-breaking space (\\u00A0)`)
      if (ZERO_WIDTH_REGEX.test(value)) {
        ZERO_WIDTH_REGEX.lastIndex = 0
        errors.push(`${filePath}:${lineNo}: ${key}: contains zero-width/bidi character`)
      }
      if (TRAILING_WS_REGEX.test(value))
        errors.push(`${filePath}:${lineNo}: ${key}: trailing whitespace`)
    }

    if (entries.has(key)) {
      errors.push(`${filePath}:${lineNo}: duplicate key "${key}" (first on line ${entries.get(key)!.line})`)
      continue
    }
    entries.set(key, { line: lineNo, key, value })

    if (/\t/.test(value))
      errors.push(`${filePath}:${lineNo}: ${key}: contains embedded tab (\\t)`)
    if (/\uFFFD/.test(value))
      errors.push(`${filePath}:${lineNo}: ${key}: contains replacement character (\\uFFFD)`)

    for (const m of value.matchAll(INVALID_SECTION_REGEX)) {
      errors.push(`${filePath}:${lineNo}: ${key}: invalid § code ${snippet(value, m.index ?? 0, m[0].length)}`)
    }

    for (const tok of findInvalidBackslashes(value)) {
      errors.push(`${filePath}:${lineNo}: ${key}: invalid backslash escape "${tok}" under ${HEADER}`)
    }

    if (!MOD_UI_KEY_REGEX.test(key)) {
      for (const m of value.matchAll(/%+/g)) {
        if (m[0].length % 2 === 1) {
          errors.push(`${filePath}:${lineNo}: ${key}: unescaped odd '%' run (${m[0]}) at ${snippet(value, m.index ?? 0, m[0].length)}`)
        }
      }
    }
    else {
      for (const m of value.matchAll(/%+/g)) {
        if (m[0].length % 2 === 1) {
          const idx = (m.index ?? 0) + m[0].length - 1
          if (!FORMAT_SPEC_PREFIX_REGEX.test(value.slice(idx))) {
            errors.push(`${filePath}:${lineNo}: ${key}: invalid format specifier at ${snippet(value, idx)}`)
          }
        }
      }
    }

    for (const m of value.matchAll(DEAD_OR_STACKED_REGEX)) {
      errors.push(`${filePath}:${lineNo}: ${key}: redundant/dead formatting code "${m[0]}" at ${snippet(value, m.index ?? 0, m[0].length)}`)
    }
  }

  if (fix) {
    const nextContent = `${lines.join('\n')}\n`
    if (nextContent !== raw) {
      writeFileSync(filePath, nextContent, 'utf8')
    }
  }

  return { path: filePath, name, entries, errors, fixes }
}

export function checkFtbqLang(fix = false, targetPaths?: string[]): { errors: string[], warnings: string[], totalFixes: number } {
  // Always inspect every locale so cross-locale checks against en_us.lang stay accurate
  // even when lint-staged passes only a single modified file on argv.
  const files = globSync(LANG_GLOB).sort()
  if (!files.length)
    throw new Error(`No lang files found by glob ${LANG_GLOB}`)

  const targets = targetPaths?.length
    ? new Set(targetPaths.map(p => resolve(p)))
    : null

  const parsed = files.map(f => processFile(f, fix && (!targets || targets.has(resolve(f)))))
  const errors = parsed.flatMap(p => p.errors)
  const warnings: string[] = []
  const totalFixes = parsed.reduce((sum, p) => sum + p.fixes, 0)

  const en = parsed.find(p => p.name === SOURCE_FILE)
  if (!en)
    throw new Error(`Source locale "${SOURCE_FILE}" not found among ${files.join(', ')}`)

  for (const p of parsed) {
    if (p.name === SOURCE_FILE) continue

    const missing: string[] = []
    for (const [key, enEntry] of en.entries) {
      const tr = p.entries.get(key)
      if (!tr) {
        missing.push(key)
        continue
      }

      const enPlaceholders = extractPlaceholders(enEntry.value)
      const trPlaceholders = extractPlaceholders(tr.value)
      if (enPlaceholders.join('\0') !== trPlaceholders.join('\0')) {
        errors.push(
          `${p.path}:${tr.line}: ${key}: placeholder mismatch vs ${SOURCE_FILE} `
          + `(en=${JSON.stringify(enPlaceholders)}, ${p.name}=${JSON.stringify(trPlaceholders)})`
        )
      }

      if (/§0/.test(tr.value) && !/§0/.test(enEntry.value)) {
        errors.push(
          `${p.path}:${tr.line}: ${key}: uses §0 (black) when ${SOURCE_FILE} does not (likely meant §r)`
        )
      }
    }

    if (missing.length) {
      warnings.push(`${p.path}: missing ${missing.length} key(s) vs ${SOURCE_FILE}: ${missing.join(', ')}`)
    }

    const extraNonUi = [...p.entries.keys()].filter(k => !en.entries.has(k) && !MOD_UI_KEY_REGEX.test(k))
    if (extraNonUi.length) {
      warnings.push(`${p.path}: ${extraNonUi.length} extra non-UI key(s) absent from ${SOURCE_FILE}: ${extraNonUi.join(', ')}`)
    }
  }

  return { errors, warnings, totalFixes }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const fix = args.includes('--fix')
  const targetPaths = args.filter(a => a !== '--fix')
  const { errors, warnings, totalFixes } = checkFtbqLang(fix, targetPaths)

  for (const w of warnings)
    consola.warn(w)

  if (fix && totalFixes > 0)
    consola.info(`Applied ${totalFixes} safe autofix(es) across resources/ftbquests/lang/*.lang`)

  if (errors.length > 0) {
    for (const e of errors)
      consola.error(e)
    consola.fail(`ftbq-lang validation failed with ${errors.length} error(s).`)
    process.exitCode = 1
  }
  else {
    consola.success(`ftbq-lang validation passed${warnings.length ? ` (${warnings.length} warning(s))` : ''}.`)
  }
}
