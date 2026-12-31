/**
 * Unified long-running Git clean/smudge filter driver (protocol v2).
 *
 * Replaces 10 single-shot `sed`/`perl`/`jq` filters with a single Node.js
 * process per Git invocation, eliminating per-file MSYS2 `sh.exe` spawns and
 * external tool dependencies (`perl`, `sed`, `jq`).
 *
 * Protocol: https://git-scm.com/docs/gitattributes#_long_running_filter_process
 */

import { Buffer } from 'node:buffer'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const PKT_MAX_DATA = 65516 // 65520 - 4-byte hex length prefix
const FLUSH_PKT = Buffer.from('0000')

const SERVERSIDE_CFG_RE = /(?:^[ \t]*\n)?(?:^[ \t]*#[^\n]*\n)+(?=(?: {4}(?:S:hiveLightLevel|B:particleFX|S:blockSelectorModifierKeys|B:hideRedundantNegativeSpace)| {8}B:active(?:_knowledge_fragments)?| {12}(?:B:energy|B:hints|I:speed)| {16}(?:B:enabled|S:[xy]Position))=)/gm

const SERVERSIDE_CFG_PATHS = new Set([
  'config/astralsorcery.cfg',
  'config/forestry/common.cfg',
  'config/reccomplex.cfg',
])

const REMOVE_DATE_PATHS = new Set([
  'config/splash.properties',
  'config/craftpresence.properties',
  'config/packetfixer.properties',
])

const JSON_SORT_RE = /^config\/(?:xaero|crash_assistant)\/.*\.json$/

const BARITONE_JAR_RE = /^baritone-.*\.jar$/i

// Cache once per filter-process invocation (short-lived per git command).
let baritonePresent

function hasBaritoneJar() {
  if (baritonePresent !== undefined) return baritonePresent
  try {
    baritonePresent = existsSync('mods') && readdirSync('mods').some(name => BARITONE_JAR_RE.test(name))
  }
  catch {
    baritonePresent = false
  }
  return baritonePresent
}

function asciiDowncase(str) {
  return str.replace(/[A-Z]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 32))
}

function itemBlacklistKey(line) {
  return line.replace(/0*(\d+)/g, (_, digits) => `${String(digits.length).padStart(4, '0')}${digits}`)
}

function cmpAscii(a, b) {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/**
 * Minimal lexeme-preserving JSON parser so `json-sorter` and `relauncher_local`
 * preserve exact numeric tokens like `13.0` / `0.0` (matching `jq 1.8.1`).
 */
function parseJsonRaw(input) {
  let i = 0
  const len = input.length

  function skipWs() {
    while (i < len) {
      const c = input.charCodeAt(i)
      if (c === 32 || c === 9 || c === 10 || c === 13) i++
      else break
    }
  }

  function parseStringRaw() {
    const start = i
    if (input.charCodeAt(i) !== 34) throw new SyntaxError(`Expected string at ${i}`)
    i++
    while (i < len) {
      const c = input.charCodeAt(i++)
      if (c === 92) { // backslash
        i++
      }
      else if (c === 34) {
        const raw = input.slice(start, i)
        return { kind: 'string', raw, value: JSON.parse(raw) }
      }
    }
    throw new SyntaxError(`Unterminated string at ${start}`)
  }

  function parseNumberRaw() {
    const start = i
    if (input.charCodeAt(i) === 45) i++
    while (i < len) {
      const c = input.charCodeAt(i)
      if ((c >= 48 && c <= 57) || c === 46 || c === 101 || c === 69 || c === 43 || c === 45) i++
      else break
    }
    const raw = input.slice(start, i)
    // Validate syntax strictly
    JSON.parse(raw)
    return { kind: 'raw', raw }
  }

  function parseValue() {
    skipWs()
    const ch = input.charCodeAt(i)
    if (ch === 123) { // {
      i++
      const entries = []
      skipWs()
      if (input.charCodeAt(i) === 125) {
        i++
        return { kind: 'object', entries }
      }
      while (true) {
        skipWs()
        const keyNode = parseStringRaw()
        skipWs()
        if (input.charCodeAt(i++) !== 58) throw new SyntaxError(`Expected ':' at ${i - 1}`)
        const val = parseValue()
        entries.push({ key: keyNode.value, keyRaw: keyNode.raw, value: val })
        skipWs()
        const sep = input.charCodeAt(i++)
        if (sep === 125) break
        if (sep !== 44) throw new SyntaxError(`Expected ',' or '}' at ${i - 1}`)
      }
      return { kind: 'object', entries }
    }
    if (ch === 91) { // [
      i++
      const items = []
      skipWs()
      if (input.charCodeAt(i) === 93) {
        i++
        return { kind: 'array', items }
      }
      while (true) {
        items.push(parseValue())
        skipWs()
        const sep = input.charCodeAt(i++)
        if (sep === 93) break
        if (sep !== 44) throw new SyntaxError(`Expected ',' or ']' at ${i - 1}`)
      }
      return { kind: 'array', items }
    }
    if (ch === 34) return parseStringRaw()
    if (ch === 116 && input.startsWith('true', i)) {
      i += 4
      return { kind: 'raw', raw: 'true' }
    }
    if (ch === 102 && input.startsWith('false', i)) {
      i += 5
      return { kind: 'raw', raw: 'false' }
    }
    if (ch === 110 && input.startsWith('null', i)) {
      i += 4
      return { kind: 'raw', raw: 'null' }
    }
    return parseNumberRaw()
  }

  const root = parseValue()
  skipWs()
  if (i !== len) throw new SyntaxError(`Unexpected trailing content at ${i}`)
  return root
}

function sortJsonKeys(node) {
  if (node.kind === 'object') {
    const sorted = node.entries
      .map(entry => ({
        key    : entry.key,
        keyRaw : entry.keyRaw,
        sortKey: asciiDowncase(entry.key),
        value  : sortJsonKeys(entry.value),
      }))
      .sort((a, b) => cmpAscii(a.sortKey, b.sortKey))
    return { kind: 'object', entries: sorted }
  }
  if (node.kind === 'array')
    return { kind: 'array', items: node.items.map(sortJsonKeys) }
  return node
}

function formatJsonRaw(node, indent = 0) {
  if (node.kind === 'raw') return node.raw
  if (node.kind === 'string') return JSON.stringify(node.value)
  const pad = '  '.repeat(indent)
  const childPad = '  '.repeat(indent + 1)
  if (node.kind === 'array') {
    if (!node.items.length) return '[]'
    return `[\n${node.items.map(item => `${childPad}${formatJsonRaw(item, indent + 1)}`).join(',\n')}\n${pad}]`
  }
  if (!node.entries.length) return '{}'
  return `{\n${node.entries.map(e => `${childPad}${JSON.stringify(e.key)}: ${formatJsonRaw(e.value, indent + 1)}`).join(',\n')}\n${pad}}`
}

function cleanItemBlacklist(text) {
  // Match Perl `<STDIN>` line splitting (each line keeps trailing `\n` except possibly EOF line).
  const rawLines = text.match(/[^\n]*\n|[^\n]+/g) ?? []
  const lines = rawLines.map(line => line.replace(/\r/g, ''))
  if (lines.length <= 14) return lines.join('')
  const head = lines.slice(0, 12)
  const mid = lines.slice(12, lines.length - 2)
  const tail = lines.slice(lines.length - 2)
  mid.sort((a, b) => cmpAscii(itemBlacklistKey(a), itemBlacklistKey(b)) || cmpAscii(a, b))
  return head.join('') + mid.join('') + tail.join('')
}

function cleanRelauncher(text) {
  if (!text.trim()) return ''
  const root = parseJsonRaw(text)
  if (root.kind !== 'object') return text
  const setProp = (key, rawVal) => {
    const existing = root.entries.find(e => e.key === key)
    if (existing) existing.value = { kind: 'raw', raw: rawVal }
    else root.entries.push({ key, keyRaw: JSON.stringify(key), value: { kind: 'raw', raw: rawVal } })
  }
  setProp('javaPath', '""')
  setProp('clearCleanroomFolder', 'true')
  setProp('args', '"-XX:+UseCompactObjectHeaders"')
  // `jq -j ... | tr -d '\r'`: 2-space pretty-printed, no trailing newline, no CR.
  return formatJsonRaw(root).replace(/\r/g, '')
}

function cleanEnderIo(text) {
  return text
    .split('\n')
    .map(line => line
      .replace(/\r$/, '')
      .replace(/S:optifineConfirmed=.*/, 'S:optifineConfirmed=0')
      .replace(/(Infinity Powder making be allowed\?[^\n]*default: )(?:\[I@[a-f0-9]*\]|\[0\])\]?$/, '$1[0]]')
      .replace(/(# Should the JEI recipe button in the machine GUIs use the vanilla icon\? \[default: )(?:true|false)(\])$/, '$1true$2'))
    .join('\n')
}

export function applyFilter(command, pathname, buf) {
  const normalizedPath = pathname.replace(/\\/g, '/')

  if (command === 'smudge') {
    if (normalizedPath === 'config/loliasm.cfg' && hasBaritoneJar()) {
      const text = buf.toString('utf8')
      const out = text
        .split('\n')
        .map(line => line.replace('B:optimizeFMLRemapper=true', 'B:optimizeFMLRemapper=false'))
        .join('\n')
      return Buffer.from(out, 'utf8')
    }
    return buf
  }

  if (command !== 'clean') return buf

  const rawText = buf.toString('utf8')

  if (normalizedPath === 'config/IC2.ini') {
    // Run on raw text so `\r\r\n` matches Perl's exact two-step `s/\r\n/\n/g; s/\r/\n/g` -> `\n\n`.
    const out = rawText
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/^; created .*\n/m, '')
    return Buffer.from(out, 'utf8')
  }

  // Git invokes `clean` before `crlf_to_git`, so normalize CRLF to LF up front
  // to match MSYS2 sed/perl behavior and preserve LF repo blobs.
  const text = rawText.replace(/\r\n/g, '\n')

  if (REMOVE_DATE_PATHS.has(normalizedPath)) {
    const out = text
      .split('\n')
      .map(line => line.replace(/#... ... .*$/, ''))
      .join('\n')
    // Keep the splash screen enabled in the repo even when a dev profile disables it locally.
    if (normalizedPath === 'config/splash.properties')
      return Buffer.from(out.replace(/^enabled=(?:true|false)$/m, 'enabled=true'), 'utf8')
    return Buffer.from(out, 'utf8')
  }

  if (normalizedPath === 'config/astralsorcery/amulet_enchantments.cfg') {
    const lines = text.match(/[^\n]*\n|[^\n]+/g) ?? []
    const out = lines.filter(line => !line.includes('default: ')).join('')
    return Buffer.from(out, 'utf8')
  }

  if (normalizedPath === 'config/ice_and_fire.cfg') {
    const out = text
      .split('\n')
      .map(line => line.replace(/2\.1474836E9/, '2.14748365E9'))
      .join('\n')
    return Buffer.from(out, 'utf8')
  }

  if (normalizedPath === 'config/jei/itemBlacklist.cfg')
    return Buffer.from(cleanItemBlacklist(text), 'utf8')

  if (JSON_SORT_RE.test(normalizedPath)) {
    if (!text.trim()) return buf
    const sorted = sortJsonKeys(parseJsonRaw(text))
    return Buffer.from(`${formatJsonRaw(sorted)}\n`, 'utf8')
  }

  if (normalizedPath === 'config/relauncher.json')
    return Buffer.from(cleanRelauncher(text), 'utf8')

  if (normalizedPath === 'config/enderio/enderio.cfg')
    return Buffer.from(cleanEnderIo(text), 'utf8')

  if (normalizedPath === 'config/loliasm.cfg') {
    const out = text
      .split('\n')
      .map(line => line.replace('B:optimizeFMLRemapper=false', 'B:optimizeFMLRemapper=true'))
      .join('\n')
    return Buffer.from(out, 'utf8')
  }

  if (normalizedPath === 'config/Universal Tweaks - Bugfixes.cfg') {
    // Keep the shaders-only VisGraph occlusion culling override local: store 256 in the repo.
    const out = text.replace(/I:"Occlusion Culling Threshold"=-?\d+/, 'I:"Occlusion Culling Threshold"=256')
    return Buffer.from(out, 'utf8')
  }

  if (normalizedPath === 'config/forge_early.cfg') {
    // Keep reducer's temporary patch-mod check bypass local: always store false in git.
    const out = text.replace(/^([ \t]*B:DISABLE_PATCH_MOD_CHECK[ \t]*=[ \t]*)(?:true|false)/m, '$1false')
    return Buffer.from(out, 'utf8')
  }

  if (normalizedPath === 'config/flare/flare.cfg') {
    // Keep mc-profile's temporary Flare stage list local: always store empty S:stages in git.
    const out = text.replace(/S:stages <[^>]*>/, 'S:stages <\n     >')
    return Buffer.from(out, 'utf8')
  }

  if (SERVERSIDE_CFG_PATHS.has(normalizedPath))
    return Buffer.from(text.replace(SERVERSIDE_CFG_RE, ''), 'utf8')

  return buf
}

function encodePktLine(payload) {
  const data = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : payload
  const lenHex = (data.length + 4).toString(16).padStart(4, '0')
  return Buffer.concat([Buffer.from(lenHex, 'ascii'), data])
}

async function writeChunk(stream, chunk) {
  if (stream.destroyed || stream.writableEnded || stream.errored) return false
  if (stream.write(chunk)) return true
  if (stream.destroyed || stream.writableEnded || stream.errored) return false
  return await new Promise((resolve) => {
    const cleanup = () => {
      stream.off('drain', onDrain)
      stream.off('close', onAbort)
      stream.off('error', onAbort)
      stream.off('finish', onAbort)
    }
    const onDrain = () => {
      cleanup()
      resolve(true)
    }
    const onAbort = () => {
      cleanup()
      resolve(false)
    }
    stream.once('drain', onDrain)
    stream.once('close', onAbort)
    stream.once('error', onAbort)
    stream.once('finish', onAbort)
  })
}

async function writePkt(stream, payload) {
  return writeChunk(stream, encodePktLine(payload))
}

async function writeBufferPackets(stream, buf) {
  for (let offset = 0; offset < buf.length; offset += PKT_MAX_DATA) {
    if (!await writePkt(stream, buf.subarray(offset, Math.min(offset + PKT_MAX_DATA, buf.length))))
      return false
  }
  return writeChunk(stream, FLUSH_PKT)
}

function createPacketReader(stream) {
  let pending = Buffer.alloc(0)
  let ended = false
  let streamErr = null
  let waitResolve = null
  let waitReject = null

  const wake = () => {
    if (waitResolve) {
      const r = waitResolve
      waitResolve = null
      waitReject = null
      r()
    }
  }

  stream.on('data', (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
    wake()
  })
  stream.on('end', () => {
    ended = true
    wake()
  })
  stream.on('close', () => {
    ended = true
    wake()
  })
  stream.on('error', (err) => {
    streamErr = err
    if (waitReject) {
      const r = waitReject
      waitResolve = null
      waitReject = null
      r(err)
    }
  })

  async function ensure(n) {
    while (pending.length < n) {
      if (streamErr) throw streamErr
      if (ended) return false
      await new Promise((resolve, reject) => {
        waitResolve = resolve
        waitReject = reject
      })
    }
    return true
  }

  async function readPacket() {
    if (!await ensure(4)) return null
    const pktLen = Number.parseInt(pending.subarray(0, 4).toString('ascii'), 16)
    if (pktLen === 0) {
      pending = pending.subarray(4)
      return { flush: true }
    }
    if (!Number.isInteger(pktLen) || pktLen < 4)
      throw new Error(`Invalid pkt-line length: ${pktLen}`)
    if (!await ensure(pktLen)) return null
    const data = pending.subarray(4, pktLen)
    pending = pending.subarray(pktLen)
    return { flush: false, data }
  }

  async function readHeaders() {
    const headers = []
    while (true) {
      const pkt = await readPacket()
      if (pkt === null) return null
      if (pkt.flush) return headers
      headers.push(pkt.data.toString('utf8').replace(/\n$/, ''))
    }
  }

  async function readDataUntilFlush() {
    const chunks = []
    while (true) {
      const pkt = await readPacket()
      if (pkt === null) return null
      if (pkt.flush) return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks)
      chunks.push(pkt.data)
    }
  }

  return { readHeaders, readDataUntilFlush }
}

export async function runServer() {
  const reader = createPacketReader(process.stdin)
  const out = process.stdout
  out.on('error', (err) => {
    if (err?.code === 'EPIPE' || err?.code === 'EOF' || err?.code === 'ECONNRESET') process.exit(0)
    throw err
  })

  const greeting = await reader.readHeaders()
  if (!greeting || !greeting.includes('git-filter-client') || !greeting.includes('version=2')) {
    process.stderr.write('git-filter-process: unexpected client handshake\n')
    process.exit(1)
  }

  try {
    if (!await writePkt(out, 'git-filter-server\n')) return
    if (!await writePkt(out, 'version=2\n')) return
    if (!await writeChunk(out, FLUSH_PKT)) return

    const caps = await reader.readHeaders()
    if (!caps) process.exit(1)

    if (caps.includes('capability=clean') && !await writePkt(out, 'capability=clean\n')) return
    if (caps.includes('capability=smudge') && !await writePkt(out, 'capability=smudge\n')) return
    if (!await writeChunk(out, FLUSH_PKT)) return

    while (true) {
      const headers = await reader.readHeaders()
      if (headers === null) break
      if (!headers.length) continue

      let command = ''
      let pathname = ''
      for (const h of headers) {
        if (h.startsWith('command=')) command = h.slice(8)
        else if (h.startsWith('pathname=')) pathname = h.slice(9)
      }

      const input = await reader.readDataUntilFlush()
      if (input === null) break

      try {
        const result = applyFilter(command, pathname, input)
        if (!await writePkt(out, 'status=success\n')) break
        if (!await writeChunk(out, FLUSH_PKT)) break
        if (!await writeBufferPackets(out, result)) break
        if (!await writeChunk(out, FLUSH_PKT)) break
      }
      catch (err) {
        process.stderr.write(`git-filter-process: failed ${command} on ${pathname}: ${err?.message ?? err}\n`)
        if (!await writePkt(out, 'status=error\n')) break
        if (!await writeChunk(out, FLUSH_PKT)) break
      }
    }
  }
  finally {
    process.stdin.destroy()
  }
}

const isMain = import.meta.main
  ?? (Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)

if (isMain) {
  runServer().catch((err) => {
    process.stderr.write(`git-filter-process: ${err?.message ?? err}\n`)
    process.exit(1)
  })
}
