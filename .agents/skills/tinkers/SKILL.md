---
name: tinkers
description: Add or modify Tinkers' Construct & ConArm materials, traits, modifiers, gear replacements, and guidebook pages or missing trait/modifier lang keys.
---

## Adding a material

1. Register castable fluid (if needed) in `scripts/cot/init.zs`.
2. Define material and traits in `scripts/cot/trait/`.
3. Add lang keys in `resources/contenttweaker/lang/` (following `lang`): `fluid.name=`, `e2ee.tconstruct.material.name=`, `e2ee.tconstruct.trait.name` / `.description`.
4. Add melting & casting recipes in `scripts/cot/recipes.zs`.

## Trait & ConArm pitfalls

- **`_armor` suffix:** ConArm auto-suffixes registered traits (`AbstractArmorTrait.create("glitch")` → `glitch_armor`). Use the suffixed ID everywhere.
- **External (mod-registered) materials:** add traits from a default-loader `.zs` via native `TinkerRegistry.getMaterial(id).addTrait(TinkerRegistry.getTrait(id), part)`; null-guard and skip IDs already in `getAllTraitsForStats(part)`. Do **not** use CoT loader or deprecated `tweakersconstruct.cfg` `S:"Trait tweaks"` (breaks on colon IDs, wipes defaults).
- **Live registry inspection:** run `/dump traits` or `/dump materials` in-game (run `/dump` to list all `scripts/debug/dump/` subcommands; full dump also logs to `crafttweaker.log`).

## Replacing mod gear with TCon/ConArm

- Reference ConArm cores with `<conarm:(helmet|chest|leggings|boots)_core>.withTag({ Material: 'material_id' })`.
- Purge replaced items in `scripts/_init/purge.zs` and remove recycling entries from `scripts/equipment/armor.zs` and `scripts/mods/immersiveengineering/recycling.zs`.

## Guidebook ("Materials and you") & trait vs. modifier

- **Trait ≠ modifier:** separate registry maps. The guidebook's modifiers section lists only entries registered **as modifiers** that also have a book page. Check the add-on's source (`pnpm mod-source <modid>`, see `zs`) for its registration and exact ID.
- **Promote trait → modifier:** look up the trait via native registry access in `.zs` and also register it as a modifier (check signatures via `pnpm zsfind` and casting rules in `zs`).
- **Missing name/description:** name and description are separate lang keys derived from the ID; override them in `resources/tconstruct/lang/` following `lang`.
- **Guidebook JSON:** pages under `resources/tconstruct/book/<locale>/modifiers/` are **not** auto-discovered — author per-locale JSONs matching the existing locale folders there and reference the page in `resources/tconstruct/book/sections/modifiers.json`.
- **Verification:** check `.zs` with `pnpm mc zs check` (see `zs`); TCon registry changes require MC reboot (`reducer`), resource-pack JSON/lang edits require F3+T or reboot.
