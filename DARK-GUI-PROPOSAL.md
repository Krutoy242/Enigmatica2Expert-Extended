# Include E2E-E Dark Mode in the modpack download

I propose shipping the dark GUI textures in the instance's `resources/` folder so players get the theme when they install E2E-E. I built on Roidrole's *A Dark Mode* 2.5.1 and removed assets for mods outside Extended.

**I added 222 GUI textures and edited 40 (262 total).** Machine inventories, the AE2 crafting tree, the E2E-E replicator, and custom menus share charcoal panels (`#313131`) and darker slots (`#222222`). Process arrows and gauges keep their indicator colors.

![Machine GUIs and the E2E-E replicator](dark-gui-previews.png)

![Planner tabs, boiler gauge and Simulation Chamber indicators](dark-gui-details.png)

**Testing and coverage.** Every GUI I opened during two hours of play displayed the dark theme. Across 448 mod JARs, 186 contained GUI textures. The pack covers 1,433 of 2,437 GUI PNG paths (58.80%), including icons and overlays. The updated build covers all 11 custom GUI paths in `resources/` outside the `minecraft` namespace, including icons, overlays, the logo, and the reactor diagram.

**Credits and release status.** The ZIP includes the MIT notice for Roidrole's work. TheGoldenProof created the earlier pack it extended. [Project history](https://github.com/roidrole/A-Dark-Mode) · [Upstream license](https://www.curseforge.com/minecraft/texture-packs/minecraft-dark-mode-mod-support/license)

This PR includes the proposal and previews. A first release can ship the textures cleared for redistribution and add others later. Thaumcraft lists supported texture packs but gives no explicit permission for my three recolors. Immersive Engineering asks authors to check before copying assets. [Thaumcraft project](https://www.curseforge.com/minecraft/mc-mods/thaumcraft) · [Immersive Engineering terms](https://www.curseforge.com/minecraft/mc-mods/immersive-engineering/license)

— kashmir
