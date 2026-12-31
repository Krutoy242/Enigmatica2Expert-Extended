# Enigmatica 2: Expert – Extended

Minecraft 1.12.2 Forge/Cleanroom modpack (ZenScript, mod configs, TS tooling).
Submodules (`.gitmodules`): `mc-tools` (see `mc-tools/.agents/AGENTS.md`, `package.json`) · `scripts/craft` · `Enigmatica2Expert-Extended.wiki`.

## Commits
Format (`commit-msg` hook; types in `dev/hooks/commit-lint.mjs`):
`<type>(<scope>): <emoji><desc>` → blank line → 1-sentence why (for players) → `Related: <hash>` if fallout.

- Changelog covers commits since the latest release tag; players never see post-tag dev bugs.
- Use `fix` only if the bug exists in the latest release tag.
- Reuse file emoji: `git log -n20 --pretty=%B -- <path>`.
- Wrap items in `[]`; resolve IDs: `.agents/find-item.sh mod:item:meta`.
- Issues: add `Fixes <full GH url>`, then `gh issue edit <N> --add-label fixed-pending-release`.
- Fixed subjects (`fixup! ` if unpushed):
  - `build(agent): 🤖improve harnesses` — agent/skill edits
  - `chore: 🔵mods updates` — human mod updates (not agent/toggle/SP-MP)
  - `chore: 🧱automatic files changes` — dev script output
  - `chore: 🧻update JEI blacklist` — `config/jei/itemBlacklist.cfg`
  - `build: 🚧dev environment changes` — other dev-only edits

## Server & Git
- `pnpm server` — dedicated server (`~server/`) on this pack's mods/configs beside client (`reducer --server`, `reducer.config.yml`).
- Never `git log -p minecraftinstance.json` (one huge line).
- Never run blanket `git checkout -- config/` or `git restore config/` — clean-only (`config/relauncher.json`) and local (`config/loliasm.cfg`, `config/Universal Tweaks - Bugfixes.cfg`, `config/forge_early.cfg`, `config/flare/flare.cfg`) filters (`git config --local --list | grep filter`) wipe dev settings.

## Launch Profiles

See skills/perf/SKILL.md

- **`dev`**: Daily local development.
- **`dev-perf`**: Profiling & benchmarking by agents.
- **`prod`**: Player release.
- **`prod-perf`**: Lag-debugging variant for players/admins.
- **`shaders`**: Heavy screenshot profile (OptiFine + latest BSL, RD 64, 9G, direct Cleanroom).
