#loader contenttweaker
#priority 8000
#modloaded plustic conarm

import crafttweaker.player.IPlayer;
import crafttweaker.item.IItemStack;
import native.net.minecraft.entity.player.EntityPlayer;
import native.net.minecraft.item.ItemStack;

import scripts.mixin.plustic.shared.ToggleBridge;

// ===========================================================================
// Toggleable material traits — read side (PlusTiC "Toggle Modifiers" GUI)
// ===========================================================================
// Available to every trait script. The PlusTiC types are reached through
// ToggleBridge because this file is loaded in the (earlier) contenttweaker
// phase, before the normal-loader registration script runs; the bridge
// functions themselves are filled in by scripts/lib/toggleTraits.zs.
//
// Register a trait id there (``armorTraitIds`` / ``toolTraitIds``) and it
// becomes a switch in the GUI:
//   armor — the trait is mirrored into ConArm's ability list by
//           scripts/mixin/plustic/toggle.zs
//   tool  — PlusTiC toggles it through item NBT on its own

// Was this armor trait switched OFF for the player in the PlusTiC GUI?
function armorTraitDisabled(player as IPlayer, id as string) as bool {
  val check = ToggleBridge.isArmorDisabled;
  if (isNull(check)) return false;
  return check(player.native as EntityPlayer, id);
}

// Was this tool trait switched OFF on the item in the PlusTiC GUI?
function toolTraitDisabled(tool as IItemStack, id as string) as bool {
  val check = ToggleBridge.isToolDisabled;
  if (isNull(check)) return false;
  return check(tool.native as ItemStack, id);
}
