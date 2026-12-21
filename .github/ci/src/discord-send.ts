/**
 * Post rendered changelog PNG slices to a Discord webhook with strict error checks.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { requireEnv } from './github-api.ts'

export const MAX_DISCORD_FILES = 10
export const MAX_DISCORD_FILE_BYTES = 10 * 1024 * 1024
export const MAX_DISCORD_TOTAL_BYTES = 25 * 1024 * 1024
const AVATAR_URL = 'https://media.forgecdn.net/avatars/820/88/638200951256555174.png'
const SLICE_RE = /^changelog_part_(\d+)\.png$/

export function collectSliceFiles(dir: string): string[] {
  const entries = readdirSync(dir)
    .map((name) => {
      const match = SLICE_RE.exec(name)
      return match ? { name, index: Number(match[1]) } : undefined
    })
    .filter((item): item is { name: string, index: number } => item !== undefined)
    .sort((a, b) => a.index - b.index)

  if (entries.length === 0) {
    throw new Error(`No changelog_part_*.png files found in ${dir}`)
  }
  if (entries.length > MAX_DISCORD_FILES) {
    throw new Error(`Too many attachments (${entries.length}); Discord allows at most ${MAX_DISCORD_FILES}`)
  }

  let totalBytes = 0
  return entries.map(({ name }) => {
    const fullPath = join(dir, name)
    const size = statSync(fullPath).size
    if (size === 0) throw new Error(`Rendered image is empty: ${fullPath}`)
    if (size > MAX_DISCORD_FILE_BYTES) {
      throw new Error(`Image exceeds 10 MB Discord limit (${size} bytes): ${fullPath}`)
    }
    totalBytes += size
    if (totalBytes > MAX_DISCORD_TOTAL_BYTES) {
      throw new Error(`Combined attachments exceed 25 MB Discord limit (${totalBytes} bytes)`)
    }
    return fullPath
  })
}

export function buildDiscordPayload(releaseName: string, releaseUrl: string): Record<string, unknown> {
  return {
    username  : '🚀 New release',
    avatar_url: AVATAR_URL,
    embeds    : [{ title: `__**${releaseName}**__`, url: releaseUrl }],
  }
}

export async function sendDiscordWebhook(options: {
  webhookUrl : string
  releaseName: string
  releaseUrl : string
  files      : string[]
  fetchImpl? : typeof fetch
}): Promise<void> {
  const { webhookUrl, releaseName, releaseUrl, files, fetchImpl = fetch } = options
  if (files.length === 0) throw new Error('Cannot send Discord announcement with zero files')
  if (files.length > MAX_DISCORD_FILES) {
    throw new Error(`Too many attachments (${files.length}); Discord allows at most ${MAX_DISCORD_FILES}`)
  }

  const form = new FormData()
  form.set('payload_json', JSON.stringify(buildDiscordPayload(releaseName, releaseUrl)))
  files.forEach((filePath, index) => {
    const data = readFileSync(filePath)
    form.set(`files[${index}]`, new Blob([data], { type: 'image/png' }), `changelog_part_${String(index).padStart(2, '0')}.png`)
  })

  const response = await fetchImpl(webhookUrl, { method: 'POST', body: form })
  if (!response.ok) {
    throw new Error(`Discord webhook failed: HTTP ${response.status} ${await response.text()}`)
  }
}

async function main(): Promise<void> {
  const dir = process.argv[2] ?? '.'
  const files = collectSliceFiles(dir)
  const releaseName = requireEnv('RELEASE_NAME')
  const releaseUrl = requireEnv('RELEASE_URL')

  if (process.env.DRY_RUN === 'true') {
    process.stdout.write(`[dry-run] Would post "${releaseName}" (${releaseUrl}) with ${files.length} file(s)\n`)
    return
  }

  const webhookUrl = requireEnv('WEBHOOK_URL')
  await sendDiscordWebhook({ webhookUrl, releaseName, releaseUrl, files })
  process.stdout.write(`Sent Discord announcement with ${files.length} image(s)\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
