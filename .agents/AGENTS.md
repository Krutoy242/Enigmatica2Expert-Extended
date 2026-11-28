# Enigmatica 2: Expert – Extended

Modpack, Minecraft 1.12.2 Forge/Cleanroom. Active dev: ZenScript, mod configs, TS toolchain.

## Directories
`scripts/` ZenScript · `config/` 400+ mod configs · `dev/` TS automation · `mc-tools/` CLI submodule (see `mc-tools/.agents/AGENTS.md` and `package.json`) · `resources/` pack overrides · `patchouli_books/` guidebook.

`minecraftinstance.json` is one huge line — never `git log -p` it.

## Commits — Conventional Commits + mandatory emoji
Format: `<type>(<scope>): <emoji><desc>` → blank → why (1 sentence, audience = players) → `Related: <hash>` if fixing another commit's fallout. Valid types and checks live in `dev/hooks/commit-lint.mjs` (enforced by `commit-msg` hook).
- Pick the emoji used before for that file: `git log -n20 --pretty=%B -- <path>`.
- Wrap item names in `[]`; resolve an ID with `.agents/find-item.sh mod:item:meta`.
- Issue fixes: add `Fixes <full GH url>` to auto-close on push, then `gh issue edit <N> --add-label fixed-pending-release`.
- `build(agent): 🤖improve harnesses` — agent harness or skill changes.
- `chore: 🔵mods updates` — human mod updates (not agent/toggle/SP-MP).
- `chore: 🧱automatic files changes` — dev script generated changes.
- `chore: 🧻update JEI blacklist` — `config/jei/itemBlacklist.cfg` edits.
- `build: 🚧dev environment changes` — other non-player dev changes.
- Prepend `fixup! ` if category exists unpushed.

## Local test server
`pnpm server` — dedicated server on this instance's mods/configs, own game dir `~server/`, runs alongside the client (`reducer` `--server` target, `reducer.config.yml`).

## Submodules
`mc-tools` · `scripts/craft` (Craft.zs) · `Enigmatica2Expert-Extended.wiki` — see `.gitmodules`.

## Git filters
Clean filters normalize configs to avoid noisy diffs (`git config --local --list | grep filter`); never run blanket `git checkout -- config/` or `git restore config/` because clean-only (`config/relauncher.json`) or local filters (`config/loliasm.cfg`) wipe dev-only settings on checkout.
