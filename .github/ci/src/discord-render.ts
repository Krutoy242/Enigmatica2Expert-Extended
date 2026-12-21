/**
 * Render release Markdown sections into GitHub Dark PNG images for Discord.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import * as cheerio from 'cheerio'
import MarkdownIt from 'markdown-it'
import { chromium } from 'playwright-core'

export const VIEWPORT_WIDTH = 800
export const DEVICE_SCALE_FACTOR = 1.5
export const DEFAULT_MAX_SLICE_HEIGHT = 2400
export const CHROMIUM_MAX_HEIGHT = Math.floor(16000 / DEVICE_SCALE_FACTOR)
export const MAX_ATTACHMENTS = 10
export const IMAGE_LOAD_TIMEOUT_MS = 8000

const ICON_RE = /^https:\/\/cdn\.jsdelivr\.net\/gh\/Krutoy242\/mc-icons(?:@[^/]+)?\//
const SLICE_FILE_RE = /^changelog_part_\d+\.png$/
const require = createRequire(import.meta.url)

function loadGitHubDarkCss(): string {
  const cssPath = require.resolve('github-markdown-css/github-markdown-dark.css')
  return readFileSync(cssPath, 'utf8')
}

/** Strip `<details>`/`<hr>` and return whether visible content remains. */
function cleanSectionHtml(sectionMarkdown: string): { html: string, hasContent: boolean } {
  const md = new MarkdownIt({ html: true, linkify: false })
  const $ = cheerio.load(md.render(sectionMarkdown), null, false)
  $('details, hr').remove()

  $('img').each((_, el) => {
    const $img = $(el)
    const src = $img.attr('src') ?? ''
    const title = $img.attr('title')
    $img.attr('loading', 'eager')
    if (ICON_RE.test(src) && title) {
      $img.wrap('<span class="mc-icon-chip"></span>')
      $img.after('<span class="mc-icon-label"></span>').next().text(title)
    }
  })

  const hasText = $.text().trim().length > 0
  const hasMedia = $('img').length > 0
  return { html: $.html(), hasContent: hasText || hasMedia }
}

/** Split release Markdown on top-level `## ` headings, dropping empty/details-only chunks. */
export function splitSections(markdown: string): string[] {
  const normalized = markdown.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []

  const parts = normalized.split(/(?=^## )/m)
    .map(part => part.trim())
    .filter(part => part.length > 0 && cleanSectionHtml(part).hasContent)

  return parts
}

/** Merge adjacent sections when there are more top-level headings than attachment slots. */
export function capSections(sections: string[], maxCount = MAX_ATTACHMENTS): string[] {
  if (sections.length <= maxCount) return sections
  const merged = sections.slice(0, maxCount - 1)
  merged.push(sections.slice(maxCount - 1).join('\n\n'))
  return merged
}

export interface SliceRect {
  y     : number
  height: number
}

/**
 * Compute vertical slice rectangles snapped between block boundaries when provided.
 */
export function sliceHeights(
  totalHeight: number,
  maxSliceHeight: number,
  breakPoints: number[] = []
): SliceRect[] {
  if (totalHeight <= 0) return []
  const sortedBreaks = [...new Set(breakPoints)]
    .filter(y => y > 0 && y < totalHeight)
    .sort((a, b) => a - b)

  const rects: SliceRect[] = []
  let y = 0
  while (y < totalHeight) {
    const remaining = totalHeight - y
    if (remaining <= maxSliceHeight) {
      rects.push({ y, height: remaining })
      break
    }

    const remainingSlices = Math.ceil(remaining / maxSliceHeight)
    const targetLimit = y + Math.ceil(remaining / remainingSlices)
    const hardLimit = y + maxSliceHeight
    const minForBudget = totalHeight - (remainingSlices - 1) * maxSliceHeight
    const inBudget = sortedBreaks.filter(bp => bp > y + 80 && bp >= minForBudget && bp <= hardLimit)
    const candidate = inBudget.length > 0
      ? inBudget.reduce((best, bp) => Math.abs(bp - targetLimit) < Math.abs(best - targetLimit) ? bp : best)
      : hardLimit
    rects.push({ y, height: candidate - y })
    y = candidate
  }
  return rects
}

/**
 * Plan slice rectangles across all sections within Discord's attachment budget.
 */
export function planSlices(
  heights: number[],
  maxSliceHeight = DEFAULT_MAX_SLICE_HEIGHT,
  maxAttachments = MAX_ATTACHMENTS,
  sectionBreaks: number[][] = []
): SliceRect[][] {
  if (heights.length === 0) return []
  if (heights.length > maxAttachments) {
    throw new Error(`Too many sections (${heights.length}) for attachment cap (${maxAttachments})`)
  }

  let limit = Math.min(maxSliceHeight, CHROMIUM_MAX_HEIGHT)
  for (let attempt = 0; attempt < 24; attempt++) {
    const planned = heights.map((h, i) => sliceHeights(h, limit, sectionBreaks[i]))
    const total = planned.reduce((sum, s) => sum + s.length, 0)
    if (total <= maxAttachments) return planned
    if (limit >= CHROMIUM_MAX_HEIGHT) {
      throw new Error(
        `Changelog needs ${total} images at ${CHROMIUM_MAX_HEIGHT}px cap (limit ${maxAttachments})`
      )
    }
    limit = Math.min(CHROMIUM_MAX_HEIGHT, Math.ceil(limit * 1.35))
  }

  throw new Error('Failed to fit changelog slices within attachment budget')
}

export function formatSliceName(index: number): string {
  return `changelog_part_${String(index).padStart(2, '0')}.png`
}

export function renderSectionHtml(sectionMarkdown: string, githubCss: string): string {
  const { html: body } = cleanSectionHtml(sectionMarkdown)

  return `<!doctype html>
<html lang="en" data-color-mode="dark" data-dark-theme="dark">
<head>
<meta charset="utf-8" />
<style>
${githubCss}
html, body {
  margin: 0;
  padding: 0;
  background: #0d1117;
  color: #e6edf3;
}
.markdown-body {
  box-sizing: border-box;
  width: ${VIEWPORT_WIDTH}px;
  padding: 20px 24px;
  background: #0d1117;
  font-size: 14px;
  line-height: 1.5;
}
.markdown-body h2:first-child {
  margin-top: 0;
}
.markdown-body > ul > li {
  display: flow-root list-item;
}
.markdown-body img {
  background-color: transparent;
}
.markdown-body .mc-icon-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 3px;
  border-radius: 3px;
  background: rgba(110, 118, 129, 0.22);
  vertical-align: middle;
  line-height: 1.25;
}
.markdown-body .mc-icon-chip img {
  width: 16px;
  height: 16px;
  image-rendering: pixelated;
}
.markdown-body .mc-icon-label {
  font-size: 0.85em;
  color: #c9d1d9;
}
.markdown-body li img[align="right"] {
  float: right;
  max-width: 46%;
  height: auto;
  margin: 2px 0 8px 12px;
  border-radius: 6px;
}
.markdown-body li img.inline-icon {
  vertical-align: middle;
  max-height: 1.35em;
}
.markdown-body table {
  display: table;
  width: 100%;
  border-collapse: collapse;
}
.markdown-body table td img {
  max-width: 30px;
  max-height: 30px;
  vertical-align: middle;
}
.markdown-body blockquote {
  margin: 4px 0 8px;
}
.markdown-body details {
  display: none;
}
.markdown-body hr {
  display: none;
}
</style>
</head>
<body>
<article class="markdown-body">
${body}
</article>
</body>
</html>`
}

export interface RenderResult {
  files: string[]
  stats: Array<{ section: number, height: number, slices: number }>
}

export async function renderChangelogImages(
  markdown: string,
  outDir: string
): Promise<RenderResult> {
  const sections = capSections(splitSections(markdown), MAX_ATTACHMENTS)
  if (sections.length === 0) {
    throw new Error('Release changelog is empty')
  }

  mkdirSync(outDir, { recursive: true })
  const githubCss = loadGitHubDarkCss()
  const executablePath = process.env.CHROME_EXECUTABLE_PATH || undefined

  const browser = await chromium.launch({
    channel: executablePath ? undefined : 'chrome',
    executablePath,
    args   : ['--no-sandbox', '--disable-dev-shm-usage'],
  })

  try {
    const context = await browser.newContext({
      viewport         : { width: VIEWPORT_WIDTH, height: 800 },
      deviceScaleFactor: DEVICE_SCALE_FACTOR,
      colorScheme      : 'dark',
    })

    const pages: Array<{
      page  : Awaited<ReturnType<typeof context.newPage>>
      height: number
      breaks: number[]
    }> = []

    for (let i = 0; i < sections.length; i++) {
      const page = await context.newPage()
      await page.setContent(renderSectionHtml(sections[i], githubCss), { waitUntil: 'domcontentloaded' })
      const failedImgs = await page.evaluate(async (timeoutMs: number) => {
        await document.fonts.ready
        const imgs = Array.from(document.querySelectorAll('img'))
        await Promise.all(imgs.map((img) => {
          img.loading = 'eager'
          if (img.complete) return Promise.resolve()
          return new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, timeoutMs)
            const done = () => {
              clearTimeout(timer)
              resolve()
            }
            img.addEventListener('load', done, { once: true })
            img.addEventListener('error', done, { once: true })
          })
        }))
        const broken = imgs.filter(img => !img.complete || img.naturalWidth === 0)
        const urls = broken.map(img => img.getAttribute('src') ?? '(no src)')
        for (const img of broken) img.remove()
        for (const img of imgs) {
          if (
            img.isConnected
            && img.getAttribute('align') !== 'right'
            && !img.closest('.mc-icon-chip')
            && !img.closest('table')
            && img.naturalHeight <= 32
          ) {
            img.classList.add('inline-icon')
          }
        }
        return urls
      }, IMAGE_LOAD_TIMEOUT_MS)

      if (failedImgs.length > 0) {
        process.stderr.write(
          `Warning: section ${i} had ${failedImgs.length} unloaded image(s): ${failedImgs.slice(0, 5).join(', ')}\n`
        )
      }

      const metrics = await page.evaluate(() => {
        const article = document.querySelector('article.markdown-body') ?? document.documentElement
        const origin = article.getBoundingClientRect().top
        const height = Math.ceil(article.getBoundingClientRect().height)
        const headingBreaks = Array.from(
          article.querySelectorAll('h2, h3, h4'),
          el => Math.max(0, Math.floor(el.getBoundingClientRect().top - origin) - 8)
        )
        const blockBreaks = Array.from(
          article.querySelectorAll('table, tbody > tr, :scope > ul > li'),
          el => Math.ceil(el.getBoundingClientRect().bottom - origin)
        )
        const breaks = [...headingBreaks, ...blockBreaks]
        return { height, breaks }
      })

      pages.push({ page, height: metrics.height, breaks: metrics.breaks })
    }

    const plans = planSlices(
      pages.map(p => p.height),
      DEFAULT_MAX_SLICE_HEIGHT,
      MAX_ATTACHMENTS,
      pages.map(p => p.breaks)
    )
    const files: string[] = []
    const stats: RenderResult['stats'] = []
    let imageIndex = 0

    for (let i = 0; i < pages.length; i++) {
      const { page, height } = pages[i]
      const rects = plans[i]
      stats.push({ section: i, height, slices: rects.length })

      for (const rect of rects) {
        const fileName = formatSliceName(imageIndex++)
        const filePath = join(outDir, fileName)
        await page.screenshot({
          path    : filePath,
          fullPage: true,
          clip    : { x: 0, y: rect.y, width: VIEWPORT_WIDTH, height: rect.height },
          type    : 'png',
        })
        files.push(filePath)
      }
      await page.close()
    }

    await context.close()
    return { files, stats }
  }
  finally {
    await browser.close()
  }
}

async function main(): Promise<void> {
  const inputPath = process.argv[2] ?? 'latest_release.md'
  const outDir = process.argv[3] ?? '.'
  if (!existsSync(inputPath)) {
    process.stderr.write(`File not found: ${inputPath}\n`)
    process.exit(1)
  }

  if (existsSync(outDir)) {
    for (const entry of readdirSync(outDir)) {
      if (SLICE_FILE_RE.test(entry)) rmSync(join(outDir, entry), { force: true })
    }
  }

  const result = await renderChangelogImages(readFileSync(inputPath, 'utf8'), outDir)
  for (const stat of result.stats) {
    process.stdout.write(`Section ${stat.section}: ${stat.height}px → ${stat.slices} image(s)\n`)
  }
  process.stdout.write(`Rendered ${result.files.length} image(s)\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
