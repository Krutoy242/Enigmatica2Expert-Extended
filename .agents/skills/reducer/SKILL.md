---
name: reducer
description: Toggle mods, reboot/monitor MC client or dedicated server (--server), locate jars, or bisect load bugs via pnpm reducer. Do NOT reboot for #reloadable .zs recipes — use zs.
---

CLI via `pnpm reducer <cmd>` (full flags/subcommands: `pnpm reducer --help`; `-y`/`--dry` for dry run; bare `pnpm reducer` opens interactive TUI).

## Agent loop

- `pnpm reducer restart --detach` recreates `TEST_E2EE_FLAT` fresh (flat, Survival, Normal, `doMobSpawning=false`, commands on) unless `--world <name>`, `--no-recreate`, or `--menu` is passed.
- `pnpm reducer ready --wait` blocks until a live player settles 2s in-world (`--menu`/`-M` waits for main menu and rejects in-world states).
- Fast reduced boot (~40s): `--only "cleanroom-relauncher" "Fugue" "e2ee-agent" "Mod A"`; Scalar/Fugue `B:DISABLE_PATCH_MOD_CHECK` is flipped and auto-restored.
- Blocking `restart` reports `LOAD ✔/✗` (exit code) and `SCRIPTS ✔/⚠` (fail with `--strict`), waits up to 15 min (`REDUCER_MONITOR_*`), and stalls fast if `debug.log` stops writing for 45s+.
- Drive the running client via `test-mc`; hot-reload `#reloadable` `.zs` recipes via `zs` instead of rebooting.

## Safety, bisect & dedicated server

- **Full-pack saves (`--world`):** never run a reduced mod roster against a real save — test on a throwaway copy and remove temporary `-Dfml.queryResult=confirm` overrides afterward.
- **Automated bisect:** `pnpm reducer ./conditions.ts [-t <trusted>] [-i <ignored>] [--force]` — file exports `isTestEnded(ctx)` and `isBugFound(ctx)` over `{ debugLog, craftTweakerLog, debugText, elapsed, crashed }`.
- **Dedicated server (`--server` on any verb; `pnpm server` = `restart --server --detach`):** runs in `~server/` (`reducer.config.yml` `server:`) with hardlinked `mods/`, readiness on `Done (…)! For help` + port. Server JVM args carry `-Dfml.queryResult=confirm`, so set `level-name` to a throwaway world before bisecting.
- **Sessions & launcher:** interrupted jar renames hold a lock (`--continue` / `--new`). Override PrismLauncher via `reducer.config.yml` `launcher:` or `REDUCER_LAUNCHER=command`.
