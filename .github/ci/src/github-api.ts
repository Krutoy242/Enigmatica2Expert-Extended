/**
 * Shared GitHub REST and GraphQL API helpers for CI scripts.
 */

import process from 'node:process'

export interface IssueComment {
  id   : number
  body?: string
  user?: { login: string }
}

export interface GitHubClient {
  rest: <T = unknown>(path: string, init?: RequestInit) => Promise<T>
  graphql: <T = unknown>(query: string, variables?: Record<string, unknown>) => Promise<T>
  listAllPages: <T>(path: string, maxPages?: number) => Promise<T[]>
}

export function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    process.stderr.write(`Missing required environment variable: ${name}\n`)
    process.exit(1)
  }
  return value
}

export function parseRepo(fullName: string): { owner: string, repo: string } {
  const [owner, repo, ...rest] = fullName.split('/')
  if (!owner || !repo || rest.length > 0) {
    throw new Error(`Invalid GITHUB_REPOSITORY: ${fullName}`)
  }
  return { owner, repo }
}

export function parsePositiveInt(raw: string, label: string): number {
  if (!/^\d+$/.test(raw) || raw === '0') {
    throw new Error(`Invalid ${label}: ${raw}`)
  }
  return Number(raw)
}

export function createGitHubClient(
  token: string,
  fetchImpl: typeof fetch = fetch,
  baseUrl = 'https://api.github.com'
): GitHubClient {
  async function rest<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
    const url = path.startsWith('http') ? path : `${baseUrl}${path.startsWith('/') ? '' : '/'}${path}`
    const response = await fetchImpl(url, {
      ...init,
      headers: {
        'accept'              : 'application/vnd.github+json',
        'authorization'       : `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        ...init.headers,
      },
    })
    if (!response.ok) {
      throw new Error(`${init.method ?? 'GET'} ${path} → ${response.status} ${await response.text()}`)
    }
    return response.status === 204 ? (undefined as T) : await response.json() as T
  }

  async function graphql<T = unknown>(
    query: string,
    variables: Record<string, unknown> = {}
  ): Promise<T> {
    const payload = await rest<{ data?: T, errors?: Array<{ message: string }> }>('/graphql', {
      method : 'POST',
      headers: { 'content-type': 'application/json' },
      body   : JSON.stringify({ query, variables }),
    })
    if (payload.errors?.length) {
      throw new Error(`GraphQL: ${payload.errors.map(e => e.message).join('; ')}`)
    }
    if (payload.data === undefined) {
      throw new Error('GraphQL response missing data')
    }
    return payload.data
  }

  async function listAllPages<T>(path: string, maxPages = 30): Promise<T[]> {
    const items: T[] = []
    const sep = path.includes('?') ? '&' : '?'
    for (let page = 1; page <= maxPages; page++) {
      const batch = await rest<T[]>(`${path}${sep}per_page=100&page=${page}`)
      items.push(...batch)
      if (batch.length < 100) break
    }
    return items
  }

  return { rest, graphql, listAllPages }
}

export async function findMarkedComment(
  client: GitHubClient,
  owner: string,
  repo: string,
  prNumber: number,
  marker: string
): Promise<{ id: number, body: string } | undefined> {
  const comments = await client.listAllPages<IssueComment>(
    `/repos/${owner}/${repo}/issues/${prNumber}/comments`
  )
  const found = comments.find(c =>
    c.body?.includes(marker)
    && (c.user?.login === 'github-actions[bot]' || c.user?.login === 'github-actions')
  )
  return found ? { id: found.id, body: found.body ?? '' } : undefined
}
