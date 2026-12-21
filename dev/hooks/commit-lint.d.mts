export const TYPES: string[]

export interface CommitLintResult {
  skipped : boolean
  parsed  : {
    type    : string
    scope   : string
    breaking: boolean
    emoji   : string
    desc    : string
    header  : string
  } | null
  errors  : string[]
  warnings: string[]
}

export function lintCommit(raw: string): CommitLintResult
export function stripComments(raw: string): string
export function splitEmoji(rest: string): { emoji: string, desc: string }
export function parseHeader(header: string): CommitLintResult['parsed']
