---
name: test-mc
description: Drive and inspect the running MC client via pnpm mc (commands, NBT, inventory, gaze/click, screenshots, perf, Flare profiling). Load for live in-game verification.
---

CLI via `pnpm mc <subcommand>` (`pnpm mc --help` for full commands/flags, backed by `e2ee-agent`) and `pnpm mc-profile` (Flare load/tick profiler).

## Workflow & gotchas

- **Avoid unnecessary reboots:** swap or reset worlds in-place via `pnpm mc join` / `pnpm mc reset`; hot-reload `#reloadable` `.zs` edits via `zs` (`pnpm mc zs reload` + `pnpm mc cmd 'ct jeiReload'`). Use `reducer` only when a full JVM reboot or mod toggle is needed.
- **Status & perf:** `pnpm mc status [--json]` reports PID, agent, world, player coords, CraftTweaker, and log freshness; `pnpm mc perf [--deep]` snapshots JVM/GC/TPS.
- **Commands:** `pnpm mc cmd "<command>"` exits non-zero when MC reports failure. Build exact block/TE states with `/setblock` + `/blockdata`.
- **Baritone first:** Run Baritone commands (`/goto`, `/mine`, `/build`, `/farm`, `/follow`, `/stop`, `/set`, or `/b <cmd>` on server-command collisions) via `pnpm mc cmd "/..."` (pass `--wait` to wait until idle) instead of manual `look`/`click`, which stay for TileEntity/GUI/gaze-lock edge cases.
- **Player targeting:** never hardcode a username — read coords from `pnpm mc status` or use `@p` (note: dead players miss `@p` until respawned).
- **Live inspection & interaction:** `nbt` (`block`/`entity`/`item`), `inv`/`give`/`take`, `look` (`--lock`/`--unlock`), `click` (genuine LWJGL mouse events), `shot`.
- **Startup benchmarking:** Load `perf` (`pnpm mc-bench`) for startup time/RAM/JFR comparisons instead of relying on Flare `LOAD_CHAIN`.
