# Optional dark GUIs for E2E-E

Kashmir proposes an optional, client-side resource pack for players who want a consistent dark inventory and machine interface across E2E-E. The README already recommends Roidrole's A Dark Mode. This proposal builds on its 1.12.2 textures and adds screens specific to the Extended mod list. Players would opt in through Minecraft's Resource Packs menu.

The prototype uses `#313131` for panel backgrounds and `#222222` for recessed slots. Machine indicators retain their colors. For example, the Immersive Engineering refinery and arc furnace use a dark background behind their process arrows, and the E2E-E replicator uses the same panel and slot tones.

## Coverage in the local E2E-E instance

| Resource pack | Matching mod GUI PNGs | Coverage |
| --- | ---: | ---: |
| A Dark Mode 2.5.1 | 1,211 / 2,437 | 49.69% |
| E2E-E Dark Mode prototype | 1,433 / 2,437 | 58.80% |

The comparison matches PNG paths in installed mod JARs against both resource pack ZIPs, counting each path once per JAR. It excludes vanilla textures and includes GUI icons and overlays. The increase of 222 measures additional texture paths. A single screen can use several textures, and the replicator override from the instance's resources directory is outside this count.

## Maintainer feedback

Would you welcome a link to this optional pack alongside A Dark Mode in the README? Before proposing a download, we would include the upstream license and credits, review redistribution terms for the additional mod textures, and test the prototype in a clean 1.12.2 client. The first in-game checks would cover arrow visibility on both Immersive Engineering machines, slot contrast on the replicator, and whether the pack takes precedence over the instance's resource overrides.

[A Dark Mode by Roidrole](https://www.curseforge.com/minecraft/texture-packs/minecraft-dark-mode-mod-support)
