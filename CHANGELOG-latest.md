## ⚡ Performance Improvements

  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/f0fd862)⚡Cache OreDictionary names in CraftTweaker
    > Speeds up startup script loading by ~1s.
  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/255aa60)⚡Disable unused Fugue patches and default mipmaps to 0
    > Disables 82 unused compatibility patches and sets default mipmap levels to 0, saving ~48 MB RAM and reducing startup CPU load.
  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/85c303a)⚡Enable Recurrent Complex lightweight mode
    > Saves up to ~176 MB peak RAM during startup while keeping all structures, lowering recommended RAM to 5 GB.
  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/cad3690)⚡Free unused frame buffers on static custom sprites
    > Saves ~33 MB RAM on startup with no visual changes.
  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/be7d69a)⚡Remove TickCentral, LagGoggles, CraftPresence, and Smooth Font
    > Removes four optional/profiling mods from the default pack, speeding up startup by ~22s and saving ~103 MB RAM.

## 🐛 Fixes


  #### Acquire

  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/c79f784)⌨️Prevent crashes during item and block checks
    > Guards against missing player or world data during item and block acquisition checks to prevent crashes.

  #### JEI

  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/2a6bd87)⌨️Skip duplicate portal spread slab entries
    > Removes duplicate portal spread slab recipes from JEI and prevents startup errors.

  #### Network

  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/9edab08)🐦Prevent 15s join timeouts and login disconnect crashes
    > Fixes a Universal Tweaks timeout bug that kicked players after 15s when joining heavy worlds, and prevents an FTB Quests client crash during login disconnects.

  #### Omnipotence

  * [🖇](https://github.com/Krutoy242/Enigmatica2Expert-Extended/commit/0f61154)👑Fix space crashes, client triggers, and MP advancements
    > Prevents crashes during atmosphere and player checks, stops Omnipotence effects from firing client-side, and grants Twilight Forest advancements to the right player in multiplayer.

## Mods changes
### 🟢 Added Mods

Icon | Summary | Reason
----:|:--------|:-------
<img src="https://media.forgecdn.net/avatars/thumbnails/1175/2/30/30/638747118536309585.png"             > |     [**AE2UEL Wireless Universal Terminal**](https://www.curseforge.com/minecraft/mc-mods/ae2uel-wireless-universal-terminal)<sup><sub>ae2wut-1.2.11.jar                                </sub></sup><br>A Better Wireless Universal Terminal for AE2UEL | Feels like we need it
-----------


### 🔴 Removed Mods

Icon | Summary | Reason
----:|:--------|:-------
<img src="https://media.forgecdn.net/avatars/thumbnails/134/37/30/30/636488657582083451.png"             > |                             [**LagGoggles**](https://www.curseforge.com/minecraft/mc-mods/laggoggles)                   <sup><sub>LagGoggles-1.12.2-5.9-140.jar                    </sub></sup><br>A minecraft forge mod which profiles and visualises lag in the world. | Moved to `optional` mod section
<img src="https://media.forgecdn.net/avatars/thumbnails/138/174/30/30/636519903439155200.png"            > |                            [**Smooth Font**](https://www.curseforge.com/minecraft/mc-mods/smooth-font)                  <sup><sub>SmoothFont-mc1.12.2-2.1.4.jar                    </sub></sup><br>Draws all font smoothly for better readability and can replace to fonts in your computer. | Moved to `optional` mod section
<img src="https://media.forgecdn.net/avatars/thumbnails/159/374/30/30/636658415780463602.png"            > |                          [**CraftPresence**](https://www.curseforge.com/minecraft/mc-mods/craftpresence)                <sup><sub>CraftPresence-2.7.1+1.12.2-forge.jar             </sub></sup><br>Completely Customize the way others see you play in Discord! | Moved to `optional` mod section
<img src="https://media.forgecdn.net/avatars/thumbnails/265/341/30/30/637229158012603596.png"            > |                            [**TickCentral**](https://www.curseforge.com/minecraft/mc-mods/tickcentral)                  <sup><sub>TickCentral-3.2.jar                              </sub></sup><br>A future proof coremod for control over in-game ticking | Lib for LagGoggles
-----------

### 🟡 Updated Mods

Icon | Summary | Old / New
----:|:--------|:---------
<img src="https://media.forgecdn.net/avatars/thumbnails/1790/428/30/30/639134569119590165.png"           > |                             [**ThaumicAPI**](https://www.curseforge.com/minecraft/mc-mods/thaumicapi)                  | <nobr>`thaumicapi-1.4.0`</nobr><br><nobr>`thaumicapi-1.4.1`</nobr><br><details><summary>Changelog ↑</summary><h3>Changed</h3> <ul> <li>Changed <code>CultistPortalRegistry</code> methods to make retrieving non-portal spawns easier</li> </ul> <hr></details>
-----------
