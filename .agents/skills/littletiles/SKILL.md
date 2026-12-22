---
name: littletiles
description: Build declarative JSON LittleTiles specs, query BloomTech/color palettes, 2x2 studio-render, verify, and give multitiles items via @mctools/agent (`pnpm mc lt|studio|give`). Use for LT models, ZS multitiles, or container-recycle balance; not generic .zs recipes.
---

Use declarative JSON specs + `pnpm mc lt build` (offline `@mctools/agent`) as the primary authoring workflow, and do NOT read `scripts/debug/lt.zs` unless you specifically need interactive in-game `/lt` commands (`check|bag|snbt|place`) on held items.

## Offline Workflow (Primary)

- **Declarative JSON spec + one-call loop:** Author `.cache/lt/<name>.json` and run `pnpm mc lt build .cache/lt/<name>.json [--out <snbt>] [--verify] [--render <png>] [--give] [--name "..."]` to compile, check invariants, verify live via `ltverify`, studio-render a 2x2 PNG, and give the item in one command.
- **Minimal schema example:** `{"grid":32,"name":"Pedestal","extends":"./base.json","palette":{"metal":"tconevo:metal_block:1","trim":"chisel:laboratory:7","glow":"randomthings:luminousblock:9"},"boxes":[["metal",0,0,0,32,2,32]],"mirrorX":[["glow",6,2,6,8,8,8,"up_left"]],"rot4":[["trim",12,2,2,20,6,6,"up_back"]],"emitters":[{"at":[6,9,6],"block":"glow","color":"#78f5ff"}],"children":[{"extends":"./part.json","onClick":{"sound":"rats:rat_flute"}}],"onClick":{"message":"Hi!"},"checks":{"maxTiles":40,"supportY":12,"exactVolume":{"metal":2048}}}`.
- **Spec fields & flat tuples:** Use flat `[mat,x0,y0,z0,x1,y1,z1,slice?]` tuples or transformable shape objects (`inner_corner`, `outer_corner`, `pillar`, `wall`, `pyramid`, `transformable`) inside `boxes`/`mirrorX`/`rot4` with string palette keys and string slices (`up_back|down_front|up_front|down_back|left_front|right_back|left_back|right_front|up_right|down_left|up_left|down_right`), plus `extends` inheritance (relative path, palette/checks merge, `boxes`/`mirrorX`/`rot4` concat, `emitters`/`itemHolders`/`onClick` replace, child merge by `name`), `emitters` (`#RRGGBB` → signed ARGB, auto-staggered `ticker`), `itemHolders` (`LittleItemHolder` displaying an item inside `frame`, interactive on `box`), `onClick` (`sound` via static `advancedDoor` or `message` via `id:"message"`), and `checks` (`maxTiles`, `supportY`, `exactVolume`).
- **Programmatic builder:** When procedural geometry is truly needed, import `LtBuilder`, `SLICE_ID`, `buildFromSpecFile`, and `withItemDisplayName` from `@mctools/agent` (`b.box(mat,...,slice?)`, `b.oct(...)`, `b.octRing(...)`, `b.mirrorX(...)`, `b.rot4(...)`, `b.addEmitter(...)`, `b.setOnClick(...)`, `b.addChild(...)`).
- **Color & BloomTech palette lookup:** Run `pnpm mc lt dump` and `pnpm mc lt palette build` once per mod/resourcepack change, then query with `pnpm mc lt palette query --color "#RRGGBB" [--face north] [--grid 32 --box x0,y0,z0,x1,y1,z1] [--glowing --min-bloom 0.8] --compact` (`id | hex | bloom`) or `inspect <modid:block[:meta]>`.
- **Giving items without shell escaping:** Run `pnpm mc give --lt=<file.snbt|.json> --name="Display Name"` (defaults item to `littletiles:multitiles`) instead of passing raw SNBT via `--nbt`.
- **Axes, encoding & export:** Orient `+Y` up, `minY=0`, `+Z` = `FRONT`, `+X` = `SIDE`; pick `grid` from `1,2,4,8,16,32` (`default:16`, `32` for detailed props), encode non-zero meta in block ID as `"modid:name:meta"` (omit `:0`), omit `color` on real blocks, and copy verified SNBT into `scripts/mods/littletiles.zs` or FTBQuests.

## Interactive In-Game Tools (Separate)

- **Held-item debugging only:** Use `/lt check|bag|snbt|place [x y z]` from `scripts/debug/lt.zs` (`#priority 10`, `#reloadable`) only when inspecting/placing a held item interactively; offline validation should always prefer `pnpm mc lt verify <file.snbt> [--max-boxes N]`.

## Gotchas

- `Lumenized` glows in-world and in `studio render`, but partial-coverage blocks (`actuallyadditions:block_colored_lamp_on`, `chisel:voidstonerunic`, `chisel:laboratory:15`) only glow where box UVs overlap emissive pixels — use `palette inspect --grid --box` or 100%-coverage blocks (`randomthings:luminousblock:*`, `chisel:glowstone1:15`) for thin strips.
- Watch rendering quirks: `chisel:antiblock` uses reverse dye metadata, `minecraft:portal` renders invisible in LittleTiles, and `littletiles:lttransparentcoloredblock:5` (Little Water) omits color alpha NBT so it passes survival `minimumTransparency=255`.
- Survival caps apply in `TEST_E2EE_FLAT` studio renders: `maxAllowedDensity=2048` tiles/block, `maxPlaceBlocks=512` total blocks, `minimumTransparency=255`; never leave temporary `scripts/debug/_*.zs` files behind.
- `LittleTransformableBox` does not override `getVolume()`, so `<littletiles:container>` dissolves sloped wedges at full AABB volume — keep `exactVolume` materials axis-aligned (0 wedges), and remember `ItemLittleBag` holds 24 block slots × 64 blocks with per-box `Math.ceil` dye accounting (`dyeVolume=2.0`, `10M` units/channel).
- Animated sprites may freeze (LoliASM).
