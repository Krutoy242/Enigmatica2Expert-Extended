/**
 * Convert release Markdown into CurseForge-compatible HTML.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import * as cheerio from 'cheerio'
import MarkdownIt from 'markdown-it'

const ICON_RE = /^https:\/\/cdn\.jsdelivr\.net\/gh\/Krutoy242\/mc-icons(?:@[^/]+)?\//

const HEADER = '<p>'
  + '<a href="https://github.com/Krutoy242/Enigmatica2Expert-Extended/releases">Changelog</a>'
  + ' ● '
  + '<a href="https://github.com/Krutoy242/Enigmatica2Expert-Extended/issues?q=is%3Aissue+is%3Aopen+sort%3Aupdated-desc+label%3Abug">Known Bugs</a>'
  + ' ● '
  + '<a href="https://github.com/Krutoy242/Enigmatica2Expert-Extended#considerations-before-updating">Update Caution</a>'
  + '</p>\n'

function escapeText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function markdownToCurseForgeHtml(markdown: string): string {
  const md = new MarkdownIt({ html: true })
  const $ = cheerio.load(md.render(markdown), null, false)

  $('img').each((_, el) => {
    const $img = $(el)
    const src = $img.attr('src') ?? ''
    const title = $img.attr('title')
    if (ICON_RE.test(src) && title) {
      $img.replaceWith(
        `<strong><span style="font-family: terminal, monaco, monospace;">📦[${escapeText(title)}]</span></strong>`
      )
    }
  })

  $('h1, h2, h3, h4, h5, h6').each((_, el) => {
    const $el = $(el)
    const tag = el.tagName.toLowerCase()
    if (tag === 'h2') {
      $el.before('<br/><hr/>').after('<br/>')
    }
    else if (tag === 'h3') {
      $el.replaceWith(
        `<br/><span style="text-decoration: underline;"><strong>${$el.html() ?? ''}</strong></span><br/>`
      )
    }
    else {
      $el.before('<br/>').after('<br/>')
    }
  })

  $('li p').each((_, el) => {
    const $el = $(el)
    $el.replaceWith($el.contents())
  })

  $('sup').remove()
  $('nobr').each((_, el) => {
    const $el = $(el)
    $el.replaceWith($el.contents())
  })

  $('th').each((_, el) => {
    const $el = $(el)
    $el.html(`<strong><span style="font-size: 1.2rem">${$el.html() ?? ''}</span></strong>`)
  })

  $('td, th').each((_, el) => {
    const $cell = $(el)
    const tag = el.tagName.toLowerCase()
    $cell.prepend('&nbsp;').append('&nbsp;')

    const colspan = Number.parseInt($cell.attr('colspan') ?? '', 10)
    $cell.removeAttr('colspan')
    if (colspan > 1) {
      const fillers = `<${tag}></${tag}>`.repeat(Math.min(colspan - 1, 16))
      $cell.after(fillers)
    }

    $cell.removeAttr('rowspan')
  })

  $('details').each((_, el) => {
    const $details = $(el)
    $details.children('summary').each((_, summaryEl) => {
      const $summary = $(summaryEl)
      $summary.replaceWith(`<p><strong>${$summary.html() ?? ''}</strong></p>`)
    })
    $details.replaceWith($details.contents())
  })

  return HEADER + $.html().replace(/<li>\s*<br\s*\/?>/gi, '<li>')
}

function main(): void {
  const sourcePath = process.argv[2] ?? 'latest_release.md'
  if (!existsSync(sourcePath)) {
    process.stderr.write(`File not found: ${sourcePath}\n`)
    process.exit(1)
  }

  const html = markdownToCurseForgeHtml(readFileSync(sourcePath, 'utf8'))
  const source = parse(sourcePath)
  const outPath = join(source.dir, `${source.name}.html`)
  writeFileSync(outPath, html)
  process.stdout.write(`Wrote ${outPath} (${html.length} bytes)\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
