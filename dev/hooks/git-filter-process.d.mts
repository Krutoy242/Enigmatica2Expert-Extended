import type { Buffer } from 'node:buffer'

export function applyFilter(command: 'clean' | 'smudge', pathname: string, buf: Buffer): Buffer
