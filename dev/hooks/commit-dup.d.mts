export interface UnpushedCommit {
  hash   : string
  subject: string
  isHead : boolean
}

export interface DuplicateMatch {
  target     : UnpushedCommit
  count      : number
  matchesHead: boolean
}

export interface GitCheckOptions {
  cwd?  : string
  env?  : NodeJS.ProcessEnv
  limit?: number
}

export function normalizeSubject(subject: string): string
export function resolveGitDir(opts?: GitCheckOptions): string | null
export function isGitOperationInProgress(opts?: GitCheckOptions): boolean
export function findUnpushedDuplicate(subject: string, commits: UnpushedCommit[]): DuplicateMatch | null
export function readUnpushedCommits(opts?: GitCheckOptions): Promise<UnpushedCommit[]>
export function checkUnpushedDuplicate(subject: string, opts?: GitCheckOptions): Promise<DuplicateMatch | null>
