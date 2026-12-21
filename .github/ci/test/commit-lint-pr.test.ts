import { describe, expect, it, vi } from 'vitest'
import {
  escapeHtml,
  MARKER,
  renderComment,
  reviewCommits,
  syncComment,
} from '../src/commit-lint-pr.ts'
import { createGitHubClient } from '../src/github-api.ts'

describe('commit-lint-pr', () => {
  it('escapes HTML and backtick runs in commit headers and worked examples', () => {
    const commits = [
      { sha: '1234567890abcdef', message: 'bad ``` <script>alert(1)</script> & more' },
    ]
    const reviewed = reviewCommits(commits)
    const body = renderComment(reviewed, 1)

    expect(body).toContain(MARKER)
    const headerLine = body.split('\n').find(l => l.startsWith('**`12345678`**'))
    expect(headerLine).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; more')
    expect(headerLine).not.toContain('<script>')
    expect(body).toContain('````')
    expect(body).toContain('Expected  <type>(<scope>): <emoji><what changed>')
  })

  it('skips generated merge commits', () => {
    const reviewed = reviewCommits([
      { sha: 'aaaaaaaa11111111', message: 'Merge branch master into feature' },
    ])
    expect(reviewed).toHaveLength(0)
  })

  it('finds and updates existing bot marker comment past page 1 and ignores human spoofs', async () => {
    const page1 = [
      { id: 1, body: `${MARKER}\nspoof`, user: { login: 'random-user' } },
      ...Array.from({ length: 99 }, (_, i) => ({ id: i + 2, body: `comment ${i}`, user: { login: 'user' } })),
    ]
    const page2 = [{ id: 101, body: `${MARKER}\nold body`, user: { login: 'github-actions[bot]' } }]
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(page1), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(page2), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 101 }), { status: 200 }))

    const client = createGitHubClient('token', fetchMock)
    const action = await syncComment(client, 'owner', 'repo', 42, `${MARKER}\nnew body`)
    expect(action).toBe('updated')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[2][0]).toContain('/issues/comments/101')
    expect(fetchMock.mock.calls[2][1]?.method).toBe('PATCH')
  })

  it('caps rendered comment size for huge pull requests and preserves commit order', () => {
    const commits = Array.from({ length: 250 }, (_, i) => ({
      sha    : String(i).padStart(8, '0'),
      message: i === 0
        ? `bad huge ${'x'.repeat(70000)}`
        : i === 249
          ? 'short bad'
          : `bad subject ${i} ${'x'.repeat(280)}`,
    }))
    const body = renderComment(reviewCommits(commits), commits.length)
    expect(body.length).toBeLessThan(65536)
    expect(body).toContain('omitted (comment size limit)')
    expect(body).not.toContain('`00000249`')
  })

  it('escapes angle brackets and ampersands', () => {
    expect(escapeHtml('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d')
  })
})
