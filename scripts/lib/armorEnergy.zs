#modloaded tconevo conarm

import native.java.util.HashSet;
import native.net.minecraft.item.ItemStack;
import native.slimeknights.tconstruct.library.utils.TagUtil;

import scripts.mixin.tconevo.shared.EnergyBridge;

// ===========================================================================
// Energized armour buffer overrides — quantum set gets 40M RF per piece
// ===========================================================================
// TconEvo computes an energized-armour buffer as `trait level * 400,000 RF` and
// only levels 1..2 exist, so a piece tops out at 800k RF and no per-material
// setting exists. scripts/mixin/tconevo/energy.zs overrides getMaxEnergyStored()
// for pieces carrying one of the traits below; nothing else changes (same
// storage, charging, damage reduction and tooltip — only the capacity).
//
// Add an armour trait id + capacity pair here to give it its own buffer
// (parallel lists, same pattern as the /dump subcommand registry). This file is
// the whole configuration surface; the mixin never needs touching.
static overrideTraitIds as [string] = [
  'quantum_power_armor',
];
static overrideCapacities as [int] = [
  40000000,
];

// Handed to the mixin (see shared.zs). 0 means "use the default capacity".
EnergyBridge.capacityOf = function (stack as ItemStack) as int {
  if (isNull(stack) || !stack.hasTagCompound()) return 0;
  val traits = TagUtil.getTraitsTagList(stack);
  for i in 0 .. traits.tagCount() {
    val id = traits.getStringTagAt(i);
    for j in 0 .. overrideTraitIds.length {
      if (overrideTraitIds[j] == id) {
        return overrideCapacities[j];
      }
    }
  }
  return 0;
};

// Native fast-path gate for the mixin: it checks this set before calling
// capacityOf, so every other energized armour piece in the pack is free.
val overrideIdSet = HashSet();
for id in overrideTraitIds {
  overrideIdSet.add(id);
}
EnergyBridge.overrideIds = overrideIdSet;
