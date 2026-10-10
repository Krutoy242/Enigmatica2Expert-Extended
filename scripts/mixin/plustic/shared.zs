#loader mixin
#modloaded plustic conarm
#priority 3000

import native.net.minecraft.entity.player.EntityPlayer;
import native.net.minecraft.item.ItemStack;

// Bridge between the PlusTiC toggle mixins and normal ZenScript.
//
// Mixin files are compiled before any mixin is applied, so a mixin can never
// reference a method that another mixin adds. Anything a mixin needs from the
// script side therefore goes through this plain ZenClass, whose members are
// filled in by a normal script at load time (scripts/lib/toggleTraits.zs).
zenClass ToggleBridge {
  // Armor trait ids registered as toggleable in PlusTiC's GUI.
  static armorTraitIds as function()string[];
  // True when the armor ability is switched off for the player in that GUI.
  static isArmorDisabled as function(EntityPlayer,string)bool;
  // True when the tool trait is switched off on the item in that GUI.
  static isToolDisabled as function(ItemStack,string)bool;
}
