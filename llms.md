@##[
  Full modpack context for AI sessions.
  Unfold with global `uncat` (https://github.com/Krutoy242/uncat)
]

# Modpack context

## Machine-level context
@~/.claude/CLAUDE.md
@~/.config/opencode/skills/**/*.md

## Agentic rules and skills
@.agents/**/*
@mc-tools/.agents/**/*

## Project
@README.md
@manifest.json
@mc-tools/README.md
@package.json
@mc-tools/package.json
@scripts/
@dev/.devonly.ignore
@mods/
@server/*

## Dev environment
@dev/
@dev/make_pack.ts
!`git --version`
!`node --version`
!`npm --version`
!`pnpm --version`

## Performance
!`ls -la dev/benchmarks/latest.md`
@dev/benchmarks/latest.md
!`ls -lt logs/benchmarks | head -n 5 || true`

## Third-party docs
@./~docs/ZenUtils.wiki/**/*.md

## TODO
!`node .agents/skills/todo/e2ee-todo.mjs list`

## Runtime and logs
!`pnpm mc status --json || true`
!`ls -lt logs | head -n 25 || true`

## Git state
!`git describe --tags --abbrev=0 || true`
!`git status -sb`
!`git log -n 30 --stat`

## Submodules git state
!`git submodule status || true`
!`git submodule foreach 'git status -sb; git diff --stat; git log -n 5 --oneline' || true`

## GitHub
!`gh pr list --state open --json number,title,headRefName,baseRefName || true`
!`gh run list --limit 20 --json databaseId,workflowName,conclusion,event,createdAt,headBranch,displayTitle || true`
