#loader mixin
#modloaded tconevo conarm
#priority 3000

import native.java.util.Set;
import native.net.minecraft.item.ItemStack;

// Bridge between the TconEvo energy mixin and normal ZenScript.
//
// Mixin files are compiled before any mixin is applied, so a mixin can never
// call a method that another mixin adds. Anything the mixin needs from the
// script side goes through this plain ZenClass, filled in by a normal script at
// load time (scripts/lib/armorEnergy.zs).
zenClass EnergyBridge {
  // Returns the RF capacity to force for this stack, or 0 for the default.
  static capacityOf as function(ItemStack)int;

  // Trait ids that actually have an override. The mixin checks this natively
  // first, so the many other energized armor pieces in the pack never pay for
  // the ZenScript callback.
  static overrideIds as Set;
}
