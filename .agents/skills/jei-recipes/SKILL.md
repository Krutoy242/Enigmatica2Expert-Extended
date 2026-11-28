---
name: jei-recipes
description: Query offline JEIExporter dumps (exports/recipes/*.json) for R (outputs) and U (inputs) without launching Minecraft; use test-mc for live checks.
---

## Usage

Run from repo root; `<id>` must match a dumped stack `name` literally (check `exports/recipes/*.json` if unsure):

- R (produced by): `bash .agents/skills/jei-recipes/jei.sh r '<id>'`
- U (used in): `bash .agents/skills/jei-recipes/jei.sh u '<id>'`

## Output & limits

- Prints `category<TAB>inputs->outputs` using only the first stack per slot and no amounts (matched alternates may not appear).
- Literal stack `name` match only (no OreDict expansion); `u` skips catalysts.
- Some categories dump an input under `output` (false positives in `r`, false negatives in `u`) — verify raw category JSON when it matters.

## Dump freshness

- Dumps live in the nested `exports/` git repo and update irregularly — check `stat -c %y exports/nameMap.json` before trusting results.
