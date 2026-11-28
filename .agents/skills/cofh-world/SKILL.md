---
name: cofh-world
description: Edit and verify CoFH World generation JSONs in config/cofh/world/ by diffing [CoFH World] blocks in logs/debug.log.
---

## Workflow

1. Edit JSON files in `config/cofh/world/` (schema: `.vscode/cofhworld.schema.json`).
2. Reload in-game: `/cofhworld reload` (via `test-mc`).
3. Run integrity diff from repo root:
   ```bash
   node .agents/skills/cofh-world/scripts/check_integrity.cjs [prevLog]
   ```
   Extracts the last `[CoFH World]` block from `logs/debug.log` to `config/cofh/world/~cofh-worldgen-*.log` and diffs against the previous log (or `[prevLog]`, an existing file: a path, or a bare filename inside `config/cofh/world/`; a mistyped one aborts before anything is written). No `[CoFH World]` block in `debug.log` is an error, not an empty diff, and a git that cannot compare is reported as a failure rather than `No differences found.`.
4. Verify only intended generators changed — unexpected reordering or parameter shifts indicate broken JSON config.
