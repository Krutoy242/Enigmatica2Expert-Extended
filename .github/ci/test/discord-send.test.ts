import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { collectSliceFiles, sendDiscordWebhook } from '../src/discord-send.ts'

const dirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'e2ee-discord-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('discord-send', () => {
  it('sorts slice files numerically rather than lexicographically', () => {
    const dir = makeTempDir()
    writeFileSync(join(dir, 'changelog_part_10.png'), 'x')
    writeFileSync(join(dir, 'changelog_part_2.png'), 'x')
    writeFileSync(join(dir, 'changelog_part_0.png'), 'x')

    const files = collectSliceFiles(dir)
    expect(files.map(f => f.split(/[/\\]/).at(-1))).toEqual([
      'changelog_part_0.png',
      'changelog_part_2.png',
      'changelog_part_10.png',
    ])
  })

  it('rejects more than 10 attachments', () => {
    const dir = makeTempDir()
    for (let i = 0; i < 11; i++) {
      writeFileSync(join(dir, `changelog_part_${String(i).padStart(2, '0')}.png`), 'x')
    }
    expect(() => collectSliceFiles(dir)).toThrow(/10/)
  })

  it('posts multipart FormData and throws on non-2xx HTTP status', async () => {
    const dir = makeTempDir()
    const file = join(dir, 'changelog_part_00.png')
    writeFileSync(file, Buffer.from([137, 80, 78, 71]))

    const okFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 204 }))
    await sendDiscordWebhook({
      webhookUrl : 'https://discord.test/webhook',
      releaseName: 'v1.89.0-beta',
      releaseUrl : 'https://github.com/test/release',
      files      : [file],
      fetchImpl  : okFetch,
    })
    const sentBody = okFetch.mock.calls[0][1]?.body
    expect(sentBody).toBeInstanceOf(FormData)
    const form = sentBody as FormData
    expect(form.get('payload_json')).toContain('v1.89.0-beta')
    expect(form.get('files[0]')).toBeInstanceOf(File)

    const failFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('bad payload', { status: 400 }))
    await expect(sendDiscordWebhook({
      webhookUrl : 'https://discord.test/webhook',
      releaseName: 'v1.89.0-beta',
      releaseUrl : 'https://github.com/test/release',
      files      : [file],
      fetchImpl  : failFetch,
    })).rejects.toThrow(/HTTP 400 bad payload/)
  })
})
