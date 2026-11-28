// Extract the latest [CoFH World] worldgen block from logs/debug.log and diff it against
// the previous ~cofh-worldgen-*.log, to catch generators that silently stopped loading.
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

// <root>/.agents/skills/cofh-world/scripts/check_integrity.cjs
const repoRoot = path.resolve(__dirname, '../../../..')
const configDir = path.join(repoRoot, 'config', 'cofh', 'world')
const logFile = path.join(repoRoot, 'logs', 'debug.log')

function getTimestamp() {
  const d = new Date()
  const pad = n => n.toString().padStart(2, '0')
  // Date format: YY-MM-DD-HH-mm-SS
  return `${d.getFullYear().toString().slice(-2)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
}

if (!fs.existsSync(logFile)) {
  console.error(`Error: logs/debug.log not found at ${logFile}`)
  process.exit(1)
}

// Resolve [prevLog] before anything is written: a mistyped argument must not leave a fresh
// ~cofh-worldgen log behind, because the next no-argument run would diff against it and
// report "No differences found." while real worldgen changes are hidden.
const specificOld = process.argv[2] // optional CLI arg: a log path, or a bare filename in configDir
let prevLogPath = null
let prevLogName = null

if (specificOld) {
  const isBareName = !path.isAbsolute(specificOld) && !/[\\/]/.test(specificOld)
  if (isBareName) {
    // A bare name means "the log of that name in configDir", but an existing file in the
    // current directory wins so the documented `check_integrity.cjs ./~cofh-worldgen-*.log`
    // form keeps working.
    const inCwd = path.resolve(specificOld)
    prevLogPath = fs.existsSync(inCwd) ? inCwd : path.join(configDir, specificOld)
  }
  else {
    prevLogPath = path.resolve(specificOld)
  }
  prevLogName = path.basename(prevLogPath)

  if (!fs.existsSync(prevLogPath) || !fs.statSync(prevLogPath).isFile()) {
    console.error(`Error: specified log not found: ${prevLogPath}`)
    process.exit(1)
  }
}

if (!fs.existsSync(configDir)) {
  fs.mkdirSync(configDir, { recursive: true })
}

const timestamp = getTimestamp()
const newLogName = `~cofh-worldgen-${timestamp}.log`
const newLogPath = path.join(configDir, newLogName)

try {
  // Read log, extract [CoFH World]: lines, keep only the last block
  const logText = fs.readFileSync(logFile, 'utf8')
  const allLines = logText.split(/\r?\n/)

  // Collect all lines containing [CoFH World]:
  const cofhLines = allLines.filter(l => l.includes('[CoFH World]:'))
  if (cofhLines.length === 0) {
    // A truncated or crashed debug.log must not look like "every generator was deleted".
    console.error(`Error: no [CoFH World] entries in ${logFile}`)
    process.exit(1)
  }

  // Find the last block starting with "Accumulating world generation files from:"
  const blockStartMarker = 'Accumulating world generation files from:'
  let lastBlockStart = -1
  for (let i = cofhLines.length - 1; i >= 0; i--) {
    if (cofhLines[i].includes(blockStartMarker)) {
      lastBlockStart = i
      break
    }
  }

  let outputLines
  if (lastBlockStart === -1) {
    // Fallback: if no block marker found, take all lines (previous behavior)
    outputLines = cofhLines
  }
  else {
    outputLines = cofhLines.slice(lastBlockStart)
  }

  // Write only the content after "[CoFH World]: " prefix
  const prefix = '[CoFH World]: '
  const extracted = outputLines.map((l) => {
    const idx = l.indexOf(prefix)
    return idx !== -1 ? l.slice(idx + prefix.length) : l
  })
  fs.writeFileSync(newLogPath, extracted.join('\n'), 'utf8')

  if (!prevLogPath) {
    // Auto-select the most recent previous log
    const files = fs.readdirSync(configDir)
      .filter(f => f.startsWith('~cofh-worldgen-') && f.endsWith('.log') && f !== newLogName)
      .sort((a, b) => {
        return fs.statSync(path.join(configDir, b)).mtimeMs - fs.statSync(path.join(configDir, a)).mtimeMs
      })

    if (files.length > 0) {
      prevLogName = files[0]
      prevLogPath = path.join(configDir, prevLogName)
    }
  }

  if (prevLogPath) {
    console.log(`Comparing with previous log: ${prevLogName}`)

    // Compare by basename from inside configDir when both logs live there: absolute
    // Windows paths would be C-quoted with doubled backslashes in git's header lines.
    const normDir = d => d.replaceAll('\\', '/').toLowerCase()
    const bothInConfigDir
      = normDir(path.dirname(prevLogPath)) === normDir(configDir)
        && normDir(path.dirname(newLogPath)) === normDir(configDir)
    const [a, b] = bothInConfigDir
      ? [path.basename(prevLogPath), path.basename(newLogPath)]
      : [prevLogPath, newLogPath].map(p => p.replaceAll('\\', '/'))

    // An argument list, not a shell string: a name containing quotes, %VAR%, $VAR or a
    // leading "-" must reach git unchanged, and "--" ends its option parsing.
    const res = spawnSync(
      'git',
      ['diff', '--no-index', '--text', '--', a, b],
      { encoding: 'utf8', cwd: bothInConfigDir ? configDir : repoRoot, windowsHide: true }
    )

    // Exit 0 means identical, exit 1 means "differs" — but git also exits 1 when it could
    // not access a path, printing to stderr and nothing to stdout. Only a diff on stdout
    // may be reported as a diff; an empty stdout at exit 1 is a real failure.
    const diff = (res.stdout || '').trim()
    const failureDetail = (res.stderr || res.error?.message || '').trim()

    if (res.error || (res.status !== 0 && (res.status !== 1 || !diff))) {
      console.error(`Error: git diff failed: ${failureDetail || `exit code ${res.status}`}`)
      process.exit(1)
    }

    if (diff) {
      console.log(diff)
    }
    else {
      console.log('No differences found.')
    }
  }
  else {
    console.log('No previous logs found for comparison.')
  }

  console.log(`New integrity log saved to: ${newLogPath}`)
}
catch (error) {
  console.error(`An error occurred: ${error.message}`)
  process.exit(1)
}
