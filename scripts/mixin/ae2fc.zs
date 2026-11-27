#modloaded ae2fc
#loader mixin

import mixin.Operation;
import native.net.minecraft.inventory.Container;
import native.net.minecraft.inventory.InventoryCrafting;

/*
  AE2 builds a 4×4 buffer (16 slots) for processing patterns, but [ME Ultimate Encoder]
  <ae2fc:ultimate_encoder> can encode up to 42 inputs. Since the AE2FC "2.7.9-unofficial"
  ASM-to-Mixin refactor (upstream 4d6b1113) the buffer size is forwarded unchanged, so a
  pattern with more than 16 inputs crashes the CPU with IndexOutOfBoundsException at slot 16.
  Before that refactor AE2FC substituted a 10×10 (100-slot) buffer whenever the width was
  above 3 (upstream b7f4ed83 "fix crash from 16+ pattern"), matching what FluidPatternDetails
  (up to 100 inputs) expects. Restore the 10×10 buffer.
*/
#mixin { targets: 'com.glodblock.github.coremod.CoreModHooks' }
zenClass MixinCoreModHooks {
  #mixin Static
  #mixin WrapMethod { method: 'wrapCraftingBuffer' }
  function wrapCraftingBuffer(container as Container, width as int, height as int, original as Operation) as InventoryCrafting {
    if (width <= 3) return original.call(container, width, height) as InventoryCrafting;
    return original.call(container, 10, 10) as InventoryCrafting;
  }
}
