#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const GIST_ID = 'b4a22715ac048ee42a33cb3e643bf76f'
const GIST_FILE = 'TODO.md'
const DEFAULT_EMOJI = '✏️'
const GRAPHEME_SEGMENTER = new Intl.Segmenter('en', { granularity: 'grapheme' })

const STOP_WORDS = new Set([
  'about',
  'add',
  'after',
  'all',
  'allow',
  'also',
  'and',
  'any',
  'are',
  'as',
  'at',
  'be',
  'because',
  'before',
  'but',
  'by',
  'can',
  'cant',
  'change',
  'craft',
  'crafting',
  'do',
  'does',
  'doesnt',
  'dont',
  'etc',
  'fix',
  'for',
  'from',
  'get',
  'give',
  'has',
  'have',
  'if',
  'in',
  'ingredient',
  'instead',
  'integrate',
  'into',
  'is',
  'it',
  'item',
  'items',
  'its',
  'just',
  'make',
  'maybe',
  'mod',
  'more',
  'need',
  'needs',
  'new',
  'no',
  'not',
  'now',
  'of',
  'on',
  'one',
  'only',
  'or',
  'other',
  'out',
  'prob',
  'probably',
  'recipe',
  'recipes',
  'remove',
  'replace',
  'same',
  'should',
  'since',
  'so',
  'some',
  'someone',
  'still',
  'such',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'they',
  'this',
  'to',
  'too',
  'update',
  'use',
  'used',
  'using',
  'very',
  'was',
  'when',
  'where',
  'which',
  'with',
  'wont',
  'work',
  'working',
])

class CliError extends Error {
  constructor(message, code = 1) {
    super(message)
    this.name = 'CliError'
    this.code = code
  }
}

function getLogPath() {
  const stateHome = process.env.XDG_STATE_HOME
  const base = stateHome === undefined || stateHome === '' ? join(homedir(), '.local', 'state') : stateHome
  return join(base, 'e2ee-todo', 'activity.jsonl')
}

function logActivity(entry) {
  try {
    const logPath = getLogPath()
    mkdirSync(dirname(logPath), { recursive: true })
    appendFileSync(logPath, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`, 'utf-8')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`WARN: activity log write failed: ${message}\n`)
  }
}

function sha256Hex(value, length) {
  return createHash('sha256').update(value, 'utf-8').digest('hex').slice(0, length)
}

function splitFirstGrapheme(text) {
  const iter = GRAPHEME_SEGMENTER.segment(text)[Symbol.iterator]()
  const first = iter.next()
  if (first.done) {
    return { first: '', rest: '' }
  }
  const grapheme = first.value.segment
  return { first: grapheme, rest: text.slice(grapheme.length) }
}

function isEmojiGrapheme(grapheme) {
  return grapheme.length > 0 && /\p{Extended_Pictographic}/u.test(grapheme)
}

function splitLeadingEmoji(body) {
  const trimmed = body.trimStart()
  const { first, rest } = splitFirstGrapheme(trimmed)
  if (!isEmojiGrapheme(first)) {
    return { emoji: '', text: trimmed }
  }
  return { emoji: first, text: rest.trimStart() }
}

function stripBulletPrefix(rawText) {
  return rawText.trim().replace(/^-\s*(?:\[[ xX]\]\s*)?/u, '')
}

function slugify(text) {
  return text
    .replaceAll(/\p{Extended_Pictographic}/gu, ' ')
    .replaceAll('\u200D', ' ')
    .replaceAll('\uFE0F', ' ')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '')
}

function normalizeForHash(body) {
  return splitLeadingEmoji(body).text.toLowerCase().replaceAll(/\s+/gu, ' ').trim()
}

function extractEntities(text) {
  const entities = new Set()
  for (const match of text.matchAll(/`([^`]+)`|\*\*([^*]+)\*\*/gu)) {
    const raw = (match[1] ?? match[2] ?? '').toLowerCase()
    for (const token of raw.split(/[^a-z0-9]+/u)) {
      if (token.length >= 2) {
        entities.add(token)
      }
    }
  }
  return entities
}

function extractTokens(text) {
  const tokens = new Set()
  const cleaned = text.toLowerCase().replaceAll(/https?:\/\/\S+/gu, ' ')
  for (const token of cleaned.split(/[^a-z0-9]+/u)) {
    if (token.length >= 2 && !STOP_WORDS.has(token) && !/^\d+$/u.test(token)) {
      tokens.add(token)
    }
  }
  return tokens
}

function intersectionCount(setA, setB) {
  let count = 0
  for (const value of setA) {
    if (setB.has(value)) {
      count += 1
    }
  }
  return count
}

function assertSingleLine(value, label) {
  if (/[\r\n]/u.test(value)) {
    throw new CliError(`${label} must be a single line (no embedded newlines)`)
  }
}

function readUtf8SingleLine(source, label) {
  if (source === 'stdin' && process.stdin.isTTY) {
    throw new CliError(`Cannot read ${label} from stdin ("-") in an interactive TTY; pipe input or use a single-quoted heredoc (<<'EOF')`)
  }
  const raw = source === 'stdin' ? readFileSync(0, 'utf-8') : readFileSync(source, 'utf-8')
  const stripped = raw.replace(/(?:\r?\n)+$/u, '')
  assertSingleLine(stripped, label)
  return stripped
}

function assertNoShellQuotingCorruption(value, label, force, allowLeadingSpace) {
  if (force) {
    return
  }
  const pattern = allowLeadingSpace ? /\s$| {2,}/u : /^\s|\s$| {2,}/u
  if (pattern.test(value)) {
    throw new CliError(`Suspicious whitespace in ${label} (${JSON.stringify(value)}) — likely bash expanding \`backticks\` inside double quotes. Pass ${label} - with a single-quoted heredoc (<<'EOF'), --text-file <path>, or single quotes '...' (pass --force if intentional).`, 2)
  }
}

function resolveTextInput(options) {
  const { allowForce, allowLeadingSpace, filePath, label, stdinState, value } = options
  if (value !== undefined && filePath !== undefined) {
    throw new CliError(`Use either ${label} or ${label}-file, not both`)
  }
  if (filePath !== undefined) {
    return readUtf8SingleLine(filePath, `${label}-file`)
  }
  if (value === undefined) {
    return
  }
  if (value === '-') {
    if (stdinState.used) {
      throw new CliError('Only one option may read from stdin ("-") per command')
    }
    stdinState.used = true
    return readUtf8SingleLine('stdin', label)
  }
  assertSingleLine(value, label)
  assertNoShellQuotingCorruption(value, label, allowForce, allowLeadingSpace)
  return value
}

function resolveChildInputs(rawChildren, label, stdinState, allowForce) {
  const out = []
  for (const rawChild of rawChildren ?? []) {
    if (rawChild === '-') {
      if (stdinState.used) {
        throw new CliError('Only one option may read from stdin ("-") per command')
      }
      stdinState.used = true
      out.push(readUtf8SingleLine('stdin', label))
      continue
    }
    assertSingleLine(rawChild, label)
    if (!allowForce && /\s$|\S {2,}/u.test(rawChild)) {
      throw new CliError(`Suspicious whitespace in ${label} (${JSON.stringify(rawChild)}) — likely bash expanding \`backticks\` inside double quotes. Pass ${label} - with a single-quoted heredoc (<<'EOF') or single quotes '...' (pass --force if intentional).`, 2)
    }
    out.push(rawChild)
  }
  return out
}

function resolveCheckInput(flags, positionals) {
  if (flags['text-file'] !== undefined) {
    if (positionals.length > 0) {
      throw new CliError('Use either positional text or --text-file, not both')
    }
    return readUtf8SingleLine(flags['text-file'], '--text-file')
  }
  if (positionals.length === 1 && positionals[0] === '-') {
    return readUtf8SingleLine('stdin', 'check')
  }
  const joined = positionals.join(' ')
  assertSingleLine(joined, 'check')
  if (joined.trim() !== '') {
    assertNoShellQuotingCorruption(joined, 'check', Boolean(flags.force), false)
  }
  return joined.trim()
}

function fetchSource(fileOverride) {
  if (fileOverride !== undefined && fileOverride !== '') {
    const content = readFileSync(fileOverride, 'utf-8')
    return { content, updatedAt: 'local-file' }
  }
  const stdout = execFileSync('gh', ['api', `gists/${GIST_ID}`], {
    encoding: 'utf-8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  const gist = JSON.parse(stdout)
  const file = gist.files?.[GIST_FILE]
  if (file === undefined || file === null) {
    throw new CliError(`Gist ${GIST_ID} does not contain ${GIST_FILE}`)
  }
  if (file.truncated === true) {
    if (typeof file.raw_url !== 'string' || file.raw_url === '') {
      throw new CliError(`Gist file ${GIST_FILE} is truncated and has no raw_url`)
    }
    const rawContent = execFileSync('gh', ['api', file.raw_url], {
      encoding: 'utf-8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    return { content: rawContent, updatedAt: String(gist.updated_at ?? '') }
  }
  if (typeof file.content !== 'string' || file.content.length === 0) {
    throw new CliError(`Gist file ${GIST_FILE} content is empty`)
  }
  return { content: file.content, updatedAt: String(gist.updated_at ?? '') }
}

function patchSource(content, fileOverride) {
  if (fileOverride !== undefined && fileOverride !== '') {
    writeFileSync(fileOverride, content, 'utf-8')
    return { updatedAt: 'local-file' }
  }
  const payload = JSON.stringify({ files: { [GIST_FILE]: { content } } })
  const stdout = execFileSync('gh', ['api', '-X', 'PATCH', `gists/${GIST_ID}`, '--input', '-'], {
    encoding: 'utf-8',
    input: payload,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  const updated = JSON.parse(stdout)
  return { updatedAt: String(updated.updated_at ?? '') }
}

function parseDocument(raw) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const hasTrailingEol = raw.endsWith(eol)
  const body = hasTrailingEol ? raw.slice(0, -eol.length) : raw
  const lines = body.split(eol)
  const rev = sha256Hex(raw, 8)

  const markers = []
  let currentH2 = ''
  let currentH3 = ''

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const headingMatch = /^(#{2,3})\s+(.+?)\s*$/u.exec(line)
    if (headingMatch !== null) {
      const level = headingMatch[1].length
      const title = headingMatch[2]
      if (level === 2) {
        currentH2 = title
        currentH3 = ''
      } else {
        currentH3 = title
      }
      markers.push({
        group: level === 2 ? '' : currentH2,
        heading: line,
        level,
        lineIndex: i,
        parentH3: '',
        title,
      })
      continue
    }
    if (currentH3 !== '' || currentH2 !== '') {
      const subMatch = /^\*\*([^*]+)\*\*:?\s*$/u.exec(line)
      if (subMatch !== null) {
        markers.push({
          group: currentH2,
          heading: line,
          level: 4,
          lineIndex: i,
          parentH3: currentH3,
          title: subMatch[1].trim(),
        })
      }
    }
  }

  const sections = []
  const items = []
  const usedSlugs = new Map()
  const usedIds = new Map()

  for (let m = 0; m < markers.length; m += 1) {
    const marker = markers[m]
    const nextMarker = markers[m + 1]
    let rangeEnd = nextMarker === undefined ? lines.length : nextMarker.lineIndex

    for (let k = marker.lineIndex + 1; k < rangeEnd; k += 1) {
      if (/^---\s*$/u.test(lines[k])) {
        rangeEnd = k
        break
      }
    }

    const sectionItems = []
    let idx = marker.lineIndex + 1
    while (idx < rangeEnd) {
      const line = lines[idx]
      const cbMatch = /^- \[([ xX])\] (.*)$/u.exec(line)
      const plainMatch = cbMatch === null ? /^- (.*)$/u.exec(line) : null
      if (cbMatch !== null || plainMatch !== null) {
        const isCheckbox = cbMatch !== null
        const checked = isCheckbox && cbMatch[1].toLowerCase() === 'x'
        const rawBody = isCheckbox ? cbMatch[2] : plainMatch[1]
        const startLine = idx
        let endLine = idx
        const children = []
        while (endLine + 1 < rangeEnd && /^\s+\S/u.test(lines[endLine + 1])) {
          endLine += 1
          children.push(lines[endLine])
        }
        const { emoji, text } = splitLeadingEmoji(rawBody)
        const baseHash = sha256Hex(normalizeForHash(rawBody), 6)
        const seenCount = (usedIds.get(baseHash) ?? 0) + 1
        usedIds.set(baseHash, seenCount)
        const id = seenCount === 1 ? baseHash : `${baseHash}-${String(seenCount)}`
        sectionItems.push({
          body: rawBody,
          checked,
          children,
          emoji,
          endLine,
          id,
          isCheckbox,
          line,
          normalized: normalizeForHash(rawBody),
          sectionSlug: '',
          startLine,
          text,
        })
        idx = endLine + 1
        continue
      }
      idx += 1
    }

    const isContainer = sectionItems.length === 0 && nextMarker !== undefined && nextMarker.level > marker.level
    if (isContainer) {
      continue
    }

    let baseSlug = marker.level === 4 && marker.parentH3 !== '' ? `${slugify(marker.parentH3)}/${slugify(marker.title)}` : slugify(marker.title)
    if (baseSlug === '' || baseSlug === '/') {
      baseSlug = `section-${String(sections.length + 1)}`
    }
    const slugCount = (usedSlugs.get(baseSlug) ?? 0) + 1
    usedSlugs.set(baseSlug, slugCount)
    const slug = slugCount === 1 ? baseSlug : `${baseSlug}-${String(slugCount)}`

    let checkboxCount = 0
    let plainCount = 0
    let emojiCount = 0
    let quoteChildCount = 0
    let starChildCount = 0

    for (const item of sectionItems) {
      item.sectionSlug = slug
      if (item.isCheckbox) {
        checkboxCount += 1
      } else {
        plainCount += 1
      }
      if (item.emoji !== '') {
        emojiCount += 1
      }
      for (const child of item.children) {
        if (/^\s+>/u.test(child)) {
          quoteChildCount += 1
        } else if (/^\s+\*/u.test(child)) {
          starChildCount += 1
        }
      }
      items.push(item)
    }

    const listStyle = plainCount > checkboxCount ? 'plain' : 'checkbox'
    const emojiDefault = sectionItems.length === 0 ? listStyle === 'checkbox' : emojiCount / sectionItems.length >= 0.7
    const childPrefix = quoteChildCount > starChildCount ? '  > ' : '  * '

    let emptyInsertLine = marker.lineIndex + 1
    for (let k = rangeEnd - 1; k > marker.lineIndex; k -= 1) {
      if (lines[k].trim() !== '') {
        emptyInsertLine = k + 1
        break
      }
    }

    sections.push({
      childPrefix,
      emojiDefault,
      emptyInsertLine,
      group: marker.group,
      heading: marker.heading,
      items: sectionItems,
      level: marker.level,
      listStyle,
      parentH3: marker.parentH3,
      rangeEnd,
      slug,
      startLine: marker.lineIndex,
      title: marker.title,
    })
  }

  return { eol, hasTrailingEol, items, lines, raw, rev, sections }
}

function serializeLines(lines, eol, hasTrailingEol) {
  return `${lines.join(eol)}${hasTrailingEol ? eol : ''}`
}

function verifyInvariants(doc, newLines, expectedDelta) {
  if (newLines.length - doc.lines.length !== expectedDelta) {
    throw new CliError(`Invariant failed: expected line delta ${String(expectedDelta)}, got ${String(newLines.length - doc.lines.length)}`)
  }
  if (doc.lines.length > 0 && doc.lines[0].startsWith('# ') && newLines[0] !== doc.lines[0]) {
    throw new CliError(`Invariant failed: first line changed from "${doc.lines[0]}" to "${newLines[0] ?? ''}"`)
  }
  const serialized = serializeLines(newLines, doc.eol, doc.hasTrailingEol)
  if (doc.eol === '\r\n') {
    const stripped = serialized.replaceAll('\r\n', '')
    if (stripped.includes('\n') || stripped.includes('\r')) {
      throw new CliError('Invariant failed: mixed line endings detected in CRLF document')
    }
  } else if (serialized.includes('\r')) {
    throw new CliError('Invariant failed: CR character detected in LF document')
  }
  return serialized
}

function resolveSection(doc, query) {
  const q = query.trim().toLowerCase()
  const qSlug = slugify(query)
  const exact = doc.sections.find((s) => s.slug === q || s.slug === qSlug || s.title.toLowerCase() === q)
  if (exact !== undefined) {
    return exact
  }
  const prefix = doc.sections.filter((s) => {
    if (s.slug.startsWith(qSlug)) {
      return true
    }
    return s.slug.split('/').some((part) => part.startsWith(qSlug))
  })
  if (prefix.length === 1) {
    return prefix[0]
  }
  const contains = doc.sections.filter((s) => {
    if (s.slug.includes(qSlug)) {
      return true
    }
    return s.title.toLowerCase().includes(q)
  })
  if (contains.length === 1) {
    return contains[0]
  }
  const candidates = contains.length > 0 ? contains : doc.sections
  const list = candidates.map((s) => s.slug).join(', ')
  throw new CliError(`Section "${query}" is ${contains.length > 1 ? 'ambiguous' : 'unknown'}. Available: ${list}`)
}

function resolveItem(doc, idQuery) {
  const q = idQuery.trim().toLowerCase()
  const exact = doc.items.find((item) => item.id === q)
  if (exact !== undefined) {
    return exact
  }
  if (q.length >= 4) {
    const prefix = doc.items.filter((item) => item.id.startsWith(q))
    if (prefix.length === 1) {
      return prefix[0]
    }
    if (prefix.length > 1) {
      throw new CliError(`ID prefix "${idQuery}" is ambiguous: ${prefix.map((i) => i.id).join(', ')}`)
    }
  }
  throw new CliError(`Item ID "${idQuery}" not found. Run "node .agents/skills/todo/e2ee-todo.mjs search" or "node .agents/skills/todo/e2ee-todo.mjs list" first.`)
}

function resolveTargetSection(doc, sectionQuery, beforeId, afterId, missingMessage) {
  if (sectionQuery !== undefined) {
    return resolveSection(doc, sectionQuery)
  }
  if (beforeId !== undefined) {
    return resolveSection(doc, resolveItem(doc, beforeId).sectionSlug)
  }
  if (afterId !== undefined) {
    return resolveSection(doc, resolveItem(doc, afterId).sectionSlug)
  }
  throw new CliError(missingMessage)
}

function findDuplicates(doc, candidateBody, excludeIds = new Set()) {
  const candidateNorm = normalizeForHash(candidateBody)
  const candidateEntities = extractEntities(candidateBody)
  const candidateTokens = extractTokens(candidateBody)
  const exact = []
  const near = []

  for (const item of doc.items) {
    if (excludeIds.has(item.id)) {
      continue
    }
    if (item.normalized === candidateNorm) {
      exact.push(item)
      continue
    }
    const itemEntities = extractEntities(item.body)
    const entityOverlap = intersectionCount(candidateEntities, itemEntities)
    if (candidateEntities.size > 0 && itemEntities.size > 0 && entityOverlap === 0) {
      continue
    }
    const itemTokens = extractTokens(item.body)
    const shared = intersectionCount(candidateTokens, itemTokens)
    const union = candidateTokens.size + itemTokens.size - shared
    const jaccard = union > 0 ? shared / union : 0
    if (shared >= 3 || (shared >= 2 && jaccard >= 0.55) || (entityOverlap >= 1 && shared >= 2)) {
      near.push({ item, jaccard, shared })
    }
  }

  near.sort((a, b) => b.jaccard - a.jaccard || b.shared - a.shared)
  return { exact, near }
}

function formatNewItemLine(section, rawText, options) {
  const cleaned = stripBulletPrefix(rawText)
  if (cleaned === '') {
    throw new CliError('Item text cannot be empty')
  }
  const { emoji: existingEmoji, text: bareText } = splitLeadingEmoji(cleaned)
  let finalEmoji = existingEmoji
  if (options.noEmoji) {
    finalEmoji = ''
  } else if (options.emoji !== undefined && options.emoji !== '') {
    finalEmoji = options.emoji.trim()
  } else if (finalEmoji === '' && section.emojiDefault) {
    finalEmoji = DEFAULT_EMOJI
  }
  const body = finalEmoji === '' ? bareText : `${finalEmoji} ${bareText}`
  const prefix = section.listStyle === 'checkbox' ? '- [ ] ' : '- '
  return `${prefix}${body}`
}

function formatChildLines(rawChildren, childPrefix) {
  return rawChildren.map((child) => (/^\s+/u.test(child) ? child : `${childPrefix}${child.trim()}`))
}

function appendSuffixToLine(line, suffix) {
  const trimmedBase = line.replace(/\s+$/u, '')
  if (suffix.length === 0) {
    return trimmedBase
  }
  if (/^[\s,.;:!?)]/u.test(suffix)) {
    return `${trimmedBase}${suffix}`
  }
  return `${trimmedBase} ${suffix}`
}

function convertItemPrefix(line, targetListStyle) {
  const stripped = stripBulletPrefix(line)
  if (targetListStyle === 'plain') {
    return `- ${stripped}`
  }
  const wasChecked = /^- \[[xX]\] /u.test(line)
  return `- [${wasChecked ? 'x' : ' '}] ${stripped}`
}

function computeInsertIndex(doc, section, options) {
  if (options.before !== undefined && options.before !== '') {
    const anchor = resolveItem(doc, options.before)
    if (anchor.sectionSlug !== section.slug) {
      throw new CliError(`Anchor ${anchor.id} is in "${anchor.sectionSlug}", not "${section.slug}"`)
    }
    return anchor.startLine
  }
  if (options.after !== undefined && options.after !== '') {
    const anchor = resolveItem(doc, options.after)
    if (anchor.sectionSlug !== section.slug) {
      throw new CliError(`Anchor ${anchor.id} is in "${anchor.sectionSlug}", not "${section.slug}"`)
    }
    return anchor.endLine + 1
  }
  if (options.bottom) {
    return section.items.length > 0 ? section.items.at(-1).endLine + 1 : section.emptyInsertLine
  }
  return section.items.length > 0 ? section.items[0].startLine : section.emptyInsertLine
}

function parseFlags(args, spec) {
  const flags = {}
  const positionals = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=')
      const key = eqIdx === -1 ? arg.slice(2) : arg.slice(2, eqIdx)
      const kind = spec[key]
      if (kind === undefined) {
        throw new CliError(`Unknown flag: --${key}`)
      }
      if (kind === 'bool') {
        flags[key] = true
      } else {
        let value
        if (eqIdx === -1) {
          i += 1
          value = args[i]
        } else {
          value = arg.slice(eqIdx + 1)
        }
        if (value === undefined) {
          throw new CliError(`Flag --${key} requires a value`)
        }
        flags[key] = kind === 'multi' ? [...(flags[key] ?? []), value] : value
      }
    } else {
      positionals.push(arg)
    }
  }
  return { flags, positionals }
}

function checkRev(doc, expectedRev) {
  if (expectedRev !== undefined && expectedRev !== '' && doc.rev !== expectedRev) {
    throw new CliError(`CONFLICT: remote TODO.md changed (expected rev ${expectedRev}, live ${doc.rev}); re-read and retry`, 3)
  }
}

function printOutput(data, asJson, humanLines) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`)
  } else {
    process.stdout.write(`${humanLines.join('\n')}\n`)
  }
}

function formatItemSummary(item) {
  const tag = item.isCheckbox ? (item.checked ? '[x]' : '[ ]') : '[-]'
  const kids = item.children.length > 0 ? ` (+${String(item.children.length)} child)` : ''
  return `${item.id} ${tag} [${item.sectionSlug}] ${item.body}${kids}`
}

function runCommand(cmd, rawArgs) {
  const commonSpec = {
    'dry-run': 'bool',
    file: 'string',
    json: 'bool',
    rev: 'string',
  }

  if (cmd === 'sections') {
    const { flags } = parseFlags(rawArgs, { file: 'string', json: 'bool' })
    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    const rows = doc.sections.map((s) => ({
      count: s.items.length,
      group: s.group,
      heading: s.heading,
      listStyle: s.listStyle,
      slug: s.slug,
    }))
    printOutput({ rev: doc.rev, sections: rows, totalItems: doc.items.length, updatedAt: src.updatedAt }, Boolean(flags.json), [`rev=${doc.rev} total=${String(doc.items.length)}`, ...rows.map((r) => `${r.slug} (${r.listStyle}, ${String(r.count)}) :: ${r.heading}`)])
    return { ok: true, rev: doc.rev }
  }

  if (cmd === 'list') {
    const { flags } = parseFlags(rawArgs, {
      file: 'string',
      json: 'bool',
      limit: 'string',
      section: 'string',
      wip: 'bool',
    })
    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    let matched = doc.items
    if (flags.section !== undefined) {
      const sec = resolveSection(doc, flags.section)
      matched = sec.items
    }
    if (flags.wip) {
      matched = matched.filter((i) => i.checked)
    }
    const limit = flags.limit === undefined ? 0 : Math.trunc(Number(flags.limit))
    const shown = limit > 0 ? matched.slice(0, limit) : matched
    printOutput({ items: shown, rev: doc.rev, total: matched.length }, Boolean(flags.json), [`rev=${doc.rev} shown=${String(shown.length)}/${String(matched.length)}`, ...shown.map(formatItemSummary)])
    return { count: shown.length, ok: true, rev: doc.rev }
  }

  if (cmd === 'search') {
    const { flags, positionals } = parseFlags(rawArgs, { file: 'string', json: 'bool', section: 'string' })
    const query = positionals.join(' ').trim()
    if (query === '') {
      throw new CliError("Usage: node .agents/skills/todo/e2ee-todo.mjs search '<query>' [--section <slug>]")
    }
    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    const terms = query.toLowerCase().split(/\s+/u).filter(Boolean)
    const pool = flags.section === undefined ? doc.items : resolveSection(doc, flags.section).items
    const hits = pool.filter((item) => {
      const haystack = `${item.body} ${item.children.join(' ')}`.toLowerCase()
      return terms.every((term) => haystack.includes(term))
    })
    printOutput({ hits, query, rev: doc.rev }, Boolean(flags.json), hits.length === 0 ? [`rev=${doc.rev} hits=0`] : [`rev=${doc.rev} hits=${String(hits.length)}`, ...hits.map(formatItemSummary)])
    return { hits: hits.length, ok: true, rev: doc.rev }
  }

  if (cmd === 'show') {
    const { flags, positionals } = parseFlags(rawArgs, { file: 'string', json: 'bool' })
    if (positionals.length !== 1) {
      throw new CliError('Usage: node .agents/skills/todo/e2ee-todo.mjs show <id>')
    }
    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    const item = resolveItem(doc, positionals[0])
    printOutput({ item, rev: doc.rev }, Boolean(flags.json), [`rev=${doc.rev} id=${item.id} section=${item.sectionSlug} line=${String(item.startLine + 1)}`, item.line, ...item.children])
    return { id: item.id, ok: true, rev: doc.rev }
  }

  if (cmd === 'check') {
    const { flags, positionals } = parseFlags(rawArgs, {
      file: 'string',
      force: 'bool',
      json: 'bool',
      'text-file': 'string',
    })
    const text = resolveCheckInput(flags, positionals)
    if (text === '') {
      throw new CliError("Usage: node .agents/skills/todo/e2ee-todo.mjs check '<proposed text>' | node .agents/skills/todo/e2ee-todo.mjs check - <<'EOF' | node .agents/skills/todo/e2ee-todo.mjs check --text-file <path>")
    }
    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    const dupes = findDuplicates(doc, stripBulletPrefix(text))
    const status = dupes.exact.length > 0 ? 'EXACT_DUPLICATE' : dupes.near.length > 0 ? 'NEAR_DUPLICATE' : 'OK'
    const lines = [`status=${status} rev=${doc.rev}`, ...dupes.exact.map((i) => `EXACT: ${formatItemSummary(i)}`), ...dupes.near.map((n) => `NEAR(${String(Math.round(n.jaccard * 100))}%): ${formatItemSummary(n.item)}`)]
    printOutput({ exact: dupes.exact, near: dupes.near, rev: doc.rev, status }, Boolean(flags.json), lines)
    return { ok: status === 'OK', status }
  }

  if (cmd === 'add') {
    const { flags } = parseFlags(rawArgs, {
      ...commonSpec,
      after: 'string',
      before: 'string',
      bottom: 'bool',
      child: 'multi',
      emoji: 'string',
      force: 'bool',
      'no-emoji': 'bool',
      section: 'string',
      text: 'string',
      'text-file': 'string',
    })
    const stdinState = { used: false }
    const resolvedText = resolveTextInput({
      allowForce: Boolean(flags.force),
      allowLeadingSpace: false,
      filePath: flags['text-file'],
      label: '--text',
      stdinState,
      value: flags.text,
    })
    if (resolvedText === undefined || resolvedText.trim() === '') {
      throw new CliError("Usage: node .agents/skills/todo/e2ee-todo.mjs add --section <slug> (--text '<text>'|--text -|--text-file <path>) [--emoji '<e>'] [--child '<note>'|--child -] [--after <id>|--before <id>|--bottom] [--force] [--dry-run]")
    }
    const resolvedChildren = resolveChildInputs(flags.child, '--child', stdinState, Boolean(flags.force))

    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    checkRev(doc, flags.rev)

    const targetSection = resolveTargetSection(doc, flags.section, flags.before, flags.after, `--section is required (or pass --after/--before <id>). Live sections: ${doc.sections.map((s) => s.slug).join(', ')}`)

    const dupes = findDuplicates(doc, stripBulletPrefix(resolvedText))
    if (dupes.exact.length > 0) {
      throw new CliError(`EXACT DUPLICATE refused: ${formatItemSummary(dupes.exact[0])}`, 2)
    }
    if (dupes.near.length > 0 && !flags.force) {
      const preview = dupes.near
        .slice(0, 3)
        .map((n) => formatItemSummary(n.item))
        .join('\n  ')
      throw new CliError(`NEAR DUPLICATE detected (pass --force if distinct):\n  ${preview}`, 2)
    }

    const newLine = formatNewItemLine(targetSection, resolvedText, {
      emoji: flags.emoji,
      noEmoji: Boolean(flags['no-emoji']),
    })
    const childLines = formatChildLines(resolvedChildren, targetSection.childPrefix)
    const block = [newLine, ...childLines]
    const insertIdx = computeInsertIndex(doc, targetSection, {
      after: flags.after,
      before: flags.before,
      bottom: Boolean(flags.bottom),
    })

    const newLines = [...doc.lines]
    newLines.splice(insertIdx, 0, ...block)
    const serialized = verifyInvariants(doc, newLines, block.length)
    const newId = sha256Hex(normalizeForHash(stripBulletPrefix(newLine)), 6)

    if (flags['dry-run']) {
      printOutput({ dryRun: true, id: newId, insertLine: insertIdx + 1, lines: block, rev: doc.rev, section: targetSection.slug }, Boolean(flags.json), [`DRY-RUN add id=${newId} section=${targetSection.slug} line=${String(insertIdx + 1)}`, ...block])
      return { dryRun: true, id: newId, ok: true, section: targetSection.slug }
    }

    const res = patchSource(serialized, flags.file)
    printOutput({ applied: true, id: newId, insertLine: insertIdx + 1, lines: block, rev: sha256Hex(serialized, 8), section: targetSection.slug, updatedAt: res.updatedAt }, Boolean(flags.json), [`APPLIED add id=${newId} section=${targetSection.slug} line=${String(insertIdx + 1)} updated=${res.updatedAt}`, ...block])
    return { applied: true, id: newId, ok: true, section: targetSection.slug, updatedAt: res.updatedAt }
  }

  if (cmd === 'start' || cmd === 'wip' || cmd === 'unstart' || cmd === 'todo') {
    const { flags, positionals } = parseFlags(rawArgs, commonSpec)
    if (positionals.length === 0) {
      throw new CliError(`Usage: node .agents/skills/todo/e2ee-todo.mjs ${cmd} <id...> [--rev <rev>] [--dry-run]`)
    }
    const targetChecked = cmd === 'start' || cmd === 'wip'
    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    checkRev(doc, flags.rev)

    const targets = positionals.map((id) => resolveItem(doc, id))
    const newLines = [...doc.lines]
    const changed = []

    for (const item of targets) {
      if (!item.isCheckbox) {
        throw new CliError(`Item ${item.id} is in plain-bullet section "${item.sectionSlug}" and has no checkbox`)
      }
      const nextLine = `- [${targetChecked ? 'x' : ' '}] ${item.body}`
      if (newLines[item.startLine] !== nextLine) {
        newLines[item.startLine] = nextLine
        changed.push({ id: item.id, line: nextLine, section: item.sectionSlug })
      }
    }

    if (changed.length === 0) {
      printOutput({ noop: true, rev: doc.rev }, Boolean(flags.json), [`NOOP: already ${targetChecked ? 'in progress [x]' : 'open [ ]'}`])
      return { noop: true, ok: true }
    }

    const serialized = verifyInvariants(doc, newLines, 0)
    if (flags['dry-run']) {
      printOutput({ changed, dryRun: true, rev: doc.rev }, Boolean(flags.json), [`DRY-RUN ${cmd} count=${String(changed.length)}`, ...changed.map((c) => `${c.id} [${c.section}] ${c.line}`)])
      return { count: changed.length, dryRun: true, ok: true }
    }

    const res = patchSource(serialized, flags.file)
    printOutput({ applied: true, changed, rev: sha256Hex(serialized, 8), updatedAt: res.updatedAt }, Boolean(flags.json), [`APPLIED ${cmd} count=${String(changed.length)} updated=${res.updatedAt}`, ...changed.map((c) => `${c.id} [${c.section}] ${c.line}`)])
    return { applied: true, count: changed.length, ok: true, updatedAt: res.updatedAt }
  }

  if (cmd === 'complete' || cmd === 'done' || cmd === 'remove' || cmd === 'rm') {
    const { flags, positionals } = parseFlags(rawArgs, commonSpec)
    if (positionals.length === 0) {
      throw new CliError(`Usage: node .agents/skills/todo/e2ee-todo.mjs ${cmd} <id...> [--rev <rev>] [--dry-run]`)
    }
    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    checkRev(doc, flags.rev)

    const seen = new Set()
    const targets = []
    for (const id of positionals) {
      const item = resolveItem(doc, id)
      if (!seen.has(item.id)) {
        seen.add(item.id)
        targets.push(item)
      }
    }

    const deleteSet = new Set()
    for (const item of targets) {
      for (let lineIdx = item.startLine; lineIdx <= item.endLine; lineIdx += 1) {
        deleteSet.add(lineIdx)
      }
    }

    const newLines = doc.lines.filter((_, idx) => !deleteSet.has(idx))
    const serialized = verifyInvariants(doc, newLines, -deleteSet.size)

    if (flags['dry-run']) {
      printOutput({ dryRun: true, removed: targets.map((t) => ({ children: t.children.length, id: t.id, line: t.line, section: t.sectionSlug })), rev: doc.rev }, Boolean(flags.json), [`DRY-RUN complete count=${String(targets.length)} lines=-${String(deleteSet.size)}`, ...targets.map(formatItemSummary)])
      return { count: targets.length, dryRun: true, ok: true }
    }

    const res = patchSource(serialized, flags.file)
    printOutput({ applied: true, removed: targets.map((t) => ({ children: t.children.length, id: t.id, line: t.line, section: t.sectionSlug })), rev: sha256Hex(serialized, 8), updatedAt: res.updatedAt }, Boolean(flags.json), [
      `APPLIED complete count=${String(targets.length)} lines=-${String(deleteSet.size)} updated=${res.updatedAt}`,
      ...targets.map(formatItemSummary),
    ])
    return { applied: true, count: targets.length, ok: true, updatedAt: res.updatedAt }
  }

  if (cmd === 'edit') {
    const { flags, positionals } = parseFlags(rawArgs, {
      ...commonSpec,
      'add-child': 'multi',
      append: 'string',
      'clear-children': 'bool',
      emoji: 'string',
      force: 'bool',
      'no-emoji': 'bool',
      text: 'string',
      'text-file': 'string',
    })
    if (positionals.length !== 1) {
      throw new CliError("Usage: node .agents/skills/todo/e2ee-todo.mjs edit <id> [--text '<body>'|--text -|--text-file <path>] [--append '<suffix>'|--append -] [--emoji '<e>'|--no-emoji] [--add-child '<note>'|--add-child -] [--clear-children] [--force] [--rev <rev>] [--dry-run]")
    }
    const hasOp = flags.text !== undefined || flags['text-file'] !== undefined || flags.append !== undefined || flags.emoji !== undefined || Boolean(flags['no-emoji']) || (flags['add-child']?.length ?? 0) > 0 || Boolean(flags['clear-children'])
    if (!hasOp) {
      throw new CliError('edit requires at least one of --text, --text-file, --append, --emoji, --no-emoji, --add-child, --clear-children')
    }

    const stdinState = { used: false }
    const resolvedText = resolveTextInput({
      allowForce: Boolean(flags.force),
      allowLeadingSpace: false,
      filePath: flags['text-file'],
      label: '--text',
      stdinState,
      value: flags.text,
    })
    const resolvedAppend = resolveTextInput({
      allowForce: Boolean(flags.force),
      allowLeadingSpace: true,
      filePath: undefined,
      label: '--append',
      stdinState,
      value: flags.append,
    })
    const resolvedChildren = resolveChildInputs(flags['add-child'], '--add-child', stdinState, Boolean(flags.force))

    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    checkRev(doc, flags.rev)
    const item = resolveItem(doc, positionals[0])
    const section = resolveSection(doc, item.sectionSlug)

    let currentEmoji = item.emoji
    let currentText = item.text
    if (resolvedText !== undefined) {
      const cleaned = stripBulletPrefix(resolvedText)
      if (cleaned === '') {
        throw new CliError('--text cannot be empty')
      }
      const split = splitLeadingEmoji(cleaned)
      if (split.emoji !== '') {
        currentEmoji = split.emoji
      }
      currentText = split.text
    }
    if (flags['no-emoji']) {
      currentEmoji = ''
    } else if (flags.emoji !== undefined) {
      currentEmoji = flags.emoji.trim()
    }
    let nextBody = currentEmoji === '' ? currentText : `${currentEmoji} ${currentText}`
    if (resolvedAppend !== undefined) {
      nextBody = appendSuffixToLine(nextBody, resolvedAppend)
    }

    const prefix = item.isCheckbox ? `- [${item.checked ? 'x' : ' '}] ` : '- '
    const nextMainLine = `${prefix}${nextBody}`
    const baseChildren = flags['clear-children'] ? [] : [...item.children]
    const addedChildren = formatChildLines(resolvedChildren, section.childPrefix)
    const nextBlock = [nextMainLine, ...baseChildren, ...addedChildren]
    const oldBlockLen = item.endLine - item.startLine + 1

    const newLines = [...doc.lines]
    newLines.splice(item.startLine, oldBlockLen, ...nextBlock)
    const serialized = verifyInvariants(doc, newLines, nextBlock.length - oldBlockLen)

    if (serialized === doc.raw) {
      printOutput({ id: item.id, noop: true, rev: doc.rev }, Boolean(flags.json), [`NOOP edit id=${item.id}`])
      return { id: item.id, noop: true, ok: true }
    }

    const newId = sha256Hex(normalizeForHash(nextBody), 6)
    if (flags['dry-run']) {
      printOutput({ dryRun: true, id: newId, lines: nextBlock, oldId: item.id, rev: doc.rev, section: item.sectionSlug }, Boolean(flags.json), [`DRY-RUN edit ${item.id} -> ${newId} [${item.sectionSlug}]`, ...nextBlock])
      return { dryRun: true, id: newId, ok: true }
    }

    const res = patchSource(serialized, flags.file)
    printOutput({ applied: true, id: newId, lines: nextBlock, oldId: item.id, rev: sha256Hex(serialized, 8), section: item.sectionSlug, updatedAt: res.updatedAt }, Boolean(flags.json), [`APPLIED edit ${item.id} -> ${newId} [${item.sectionSlug}] updated=${res.updatedAt}`, ...nextBlock])
    return { applied: true, id: newId, ok: true, updatedAt: res.updatedAt }
  }

  if (cmd === 'move') {
    const { flags, positionals } = parseFlags(rawArgs, {
      ...commonSpec,
      after: 'string',
      append: 'string',
      before: 'string',
      bottom: 'bool',
      force: 'bool',
      to: 'string',
    })
    if (positionals.length === 0 || (flags.to === undefined && flags.after === undefined && flags.before === undefined)) {
      throw new CliError("Usage: node .agents/skills/todo/e2ee-todo.mjs move <id...> --to <section> [--after <id>|--before <id>|--bottom] [--append '<suffix>'|--append -] [--force] [--rev <rev>] [--dry-run]")
    }

    const stdinState = { used: false }
    const resolvedAppend = resolveTextInput({
      allowForce: Boolean(flags.force),
      allowLeadingSpace: true,
      filePath: undefined,
      label: '--append',
      stdinState,
      value: flags.append,
    })

    const src = fetchSource(flags.file)
    const doc = parseDocument(src.content)
    checkRev(doc, flags.rev)

    const targetSection = resolveTargetSection(doc, flags.to, flags.before, flags.after, "Usage: node .agents/skills/todo/e2ee-todo.mjs move <id...> --to <section> [--after <id>|--before <id>|--bottom] [--append '<suffix>'|--append -] [--force] [--rev <rev>] [--dry-run]")

    const seen = new Set()
    const targets = []
    for (const id of positionals) {
      const item = resolveItem(doc, id)
      if (!seen.has(item.id)) {
        seen.add(item.id)
        targets.push(item)
      }
    }

    if (flags.before !== undefined && seen.has(resolveItem(doc, flags.before).id)) {
      throw new CliError('Cannot use a moved item as its own --before anchor')
    }
    if (flags.after !== undefined && seen.has(resolveItem(doc, flags.after).id)) {
      throw new CliError('Cannot use a moved item as its own --after anchor')
    }

    const targetIdx = computeInsertIndex(doc, targetSection, {
      after: flags.after,
      before: flags.before,
      bottom: Boolean(flags.bottom),
    })

    const deleteSet = new Set()
    const movedLines = []
    for (const item of targets) {
      for (let lineIdx = item.startLine; lineIdx <= item.endLine; lineIdx += 1) {
        deleteSet.add(lineIdx)
      }
      let nextMain = convertItemPrefix(item.line, targetSection.listStyle)
      if (resolvedAppend !== undefined) {
        nextMain = appendSuffixToLine(nextMain, resolvedAppend)
      }
      movedLines.push(nextMain, ...item.children)
    }

    let shift = 0
    for (const deletedIdx of deleteSet) {
      if (deletedIdx < targetIdx) {
        shift += 1
      }
    }

    const remaining = doc.lines.filter((_, idx) => !deleteSet.has(idx))
    remaining.splice(targetIdx - shift, 0, ...movedLines)
    const serialized = verifyInvariants(doc, remaining, 0)

    if (serialized === doc.raw) {
      printOutput({ noop: true, rev: doc.rev }, Boolean(flags.json), ['NOOP move: already at target position'])
      return { noop: true, ok: true }
    }

    if (flags['dry-run']) {
      printOutput({ dryRun: true, moved: targets.map((t) => t.id), rev: doc.rev, to: targetSection.slug }, Boolean(flags.json), [`DRY-RUN move count=${String(targets.length)} -> ${targetSection.slug}`, ...movedLines])
      return { count: targets.length, dryRun: true, ok: true, to: targetSection.slug }
    }

    const res = patchSource(serialized, flags.file)
    printOutput({ applied: true, moved: targets.map((t) => t.id), rev: sha256Hex(serialized, 8), to: targetSection.slug, updatedAt: res.updatedAt }, Boolean(flags.json), [`APPLIED move count=${String(targets.length)} -> ${targetSection.slug} updated=${res.updatedAt}`, ...movedLines])
    return { applied: true, count: targets.length, ok: true, to: targetSection.slug, updatedAt: res.updatedAt }
  }

  throw new CliError('Usage: node .agents/skills/todo/e2ee-todo.mjs <sections|list|search|show|check|add|start|unstart|complete|edit|move> [options]')
}

function main() {
  const started = Date.now()
  const [cmd = '', ...rest] = process.argv.slice(2)
  try {
    const result = runCommand(cmd, rest)
    logActivity({ cmd, ms: Date.now() - started, ...result })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const code = error instanceof CliError ? error.code : 1
    logActivity({ cmd, code, error: message, ms: Date.now() - started, ok: false })
    process.stderr.write(`ERR: ${message}\n`)
    process.exitCode = code
  }
}

main()
