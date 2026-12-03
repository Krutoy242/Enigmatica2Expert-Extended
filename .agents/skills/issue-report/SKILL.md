---
name: issue-report
description: File terse upstream mod bug reports/replies via gh after verifying source cause. Use for mod crashes/log errors, not pack issues or PR reviews.
---

1. Check remote `CONTRIBUTING.md`, `README.md`, `.github/ISSUE_TEMPLATE*`, and org `.github`; pause only if AI is banned (`Invadermonky/*`).
2. Confirm one unfixed cause in `pnpm mod-source <modid>` (see `zs`) and default branch, reproduce at runtime, and skip duplicates via `gh issue list --repo <owner>/<repo> --state all --search ...`.
3. Fill any bug `ISSUE_TEMPLATE` tersely (keep `template.md` AI line, full-SHA link, no unsolicited fixes); else draft via `template.md`.
4. Pass `node .agents/skills/issue-report/lint-issue.mjs` (`--title '<t>' --repo <owner>/<repo>` | `--comment [--asked]`) `<file>` on non-template issues/replies before `gh issue create|comment --body-file` (single-quote `--title`).
