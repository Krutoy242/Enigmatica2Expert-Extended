---
name: reccomplex
description: Read/edit Recurrent Complex .rcst structures in structures/ via @mctools/utils/reccomplex to fix dead block/TE IDs or override broken mod structures.
---

## Library

Import from `../mc-tools/packages/utils/src/mods/reccomplex.ts` (`@mctools/utils/reccomplex` inside `mc-tools`) in a `pnpm tsx` script under a gitignored `~`-prefixed dir; read that file for block/palette/TE helpers and pre-1.11 rename tables.

```ts
const s = readRcst(f)
replaceBlock(s, 'dead:block', 'live:block', 1)
s.tileEntities = s.tileEntities.filter(te => te.id.value !== 'dead:block')
writeRcst(f, s)
```

## Rules

- **Round-trip first** (`parseRcst(serializeRcst(parseRcst(buf)))`) across the target set before editing to verify writer compatibility.
- Block IDs and `s.tileEntities` are separate: replacing one without the other leaves `Skipping BlockEntity` warnings or ghost TEs.
- Check new block metadata semantics in mod source (`pnpm mod-source`, see `zs`) — never reuse old meta blindly.
- **Overriding mod structures:** same filename in `structures/active/` shadows mod jars (`INTERNAL < MODDED < CUSTOM < SERVER`) and freezes at the current mod version — only override broken structures.
- Verify with `pnpm dev:errors` (RC loads structures at startup).
