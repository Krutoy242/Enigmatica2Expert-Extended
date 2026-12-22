---
name: perf
description: Benchmarks and profiles E2E-E startup time, GC churn, live RAM, and lag via pnpm mc-bench, JFR, jcmd, and Flare. Use when measuring or optimizing load speed, RAM, GC pauses, or TPS; not for general script fixes.
---

Run `pnpm mc-bench --help` for flags (do not read `bench.ts`). Snapshots save to `logs/benchmarks/`; never edit `dev/benchmarks/latest.md`.

## Workflow

1. Switch profile: `pnpm preset dev-perf [--xmx 3G|5G]` (details in `.agents/AGENTS.md`).
2. Benchmark: `pnpm mc-bench run <label> --gc-live` (`<label>` before flags; JFR/Flare/`log4j2-ms.xml` off).
3. Isolate one mod (`--only "cleanroom-relauncher" "Fugue" "e2ee-agent" "<Mod>"`), then confirm full-pack wins via interleaved `A, B, A, B` runs (`pnpm mc-bench compare <base...> --vs <cand...>`).
4. Verify kept changes in-world: `pnpm preset dev-perf --restart --strict`.

## Tools (one per run)

- **CPU / alloc / I/O:** `pnpm mc-bench run <label> --jfr` -> `pnpm mc-bench jfr <file.jfr>`
- **Retained RAM / leaks:** `jcmd <pid> GC.run` -> `GC.class_histogram` or `GC.heap_dump`
- **Single-stage FML:** `pnpm mc-profile --menu --stage <STAGE>` (+~25% Flare overhead; skip `GAME_LOAD`/`CORE_MOD`)
- **Log ms spikes:** Temp `-Dlog4j.configurationFile=logs/log4j2-ms.xml` + `pnpm dev:benchmark` (+~53s)
- **Mixin bytecode:** Temp `-Dmixin.debug.export=true` -> `.mixin.out/class/` + `decomp-mixin.sh`
- **In-world lag:** `pnpm preset prod-perf` -> `/perf audit`, `/flare`, LagGoggles

## Gotchas

- **Track A > Track B:** Trust `userCpu`, `allocatedApproxMb`, `gcLive`, `meta`, `cls`, `humongous`, `evacFail`; Track B (`VF`/`UT`/`FML`, `STW`, `rss`) swings ~60s on this 4-core/16GB host.
- **Live RAM:** Use `--gc-live` (G1GC `peakLive`/`endLive` include Old Gen garbage).
- **Config:** Strip temp flags from `config/relauncher.json` after use; never run `git checkout -- config/`.