#loader mixin
#modloaded tconevo conarm

import native.net.minecraft.item.ItemStack;

import scripts.mixin.tconevo.shared.EnergyBridge;

// Per-piece energy capacity override for ConArm armour.
//
// TconEvo sizes an energized-armour buffer as `trait level * 400,000 RF`, and
// only levels 1..2 exist (TconEvoArmourTraits -> ArmourTraitEnergized), so the
// hard ceiling is 800k RF per piece. The trait level is clamped on every NBT
// rebuild, so a material cannot raise it either. Raising the global
// `traitEnergizedEnergyCapacityArmour` would buff every other energized material
// in the pack (gelid_enderium, gelid_gem, ...) — not acceptable.
//
// So only getMaxEnergyStored() is overridden, and only for stacks that declare
// an override (scripts/lib/armorEnergy.zs). Everything else about the trait is
// untouched: same storage NBT, charging, damage reduction, tooltip bar.
//
// getMaxEnergyStored() is also called from TconEvo's tooltip / energy-bar /
// HUD render paths, so the ZenScript callback is gated behind a native check of
// the trait ids: pieces without an override return before crossing into ZS.
#mixin { targets: 'xyz.phanta.tconevo.integration.conarm.trait.ArmourTraitEnergized$EnergizedArmourEnergyStore' }
zenClass MixinArmourEnergyCapacity {
  #mixin Inject { method: 'getMaxEnergyStored', at: { value: 'HEAD' }, cancellable: true }
  function overridePieceCapacity(cir as mixin.CallbackInfoReturnable) as void {
    val ids = EnergyBridge.overrideIds;
    if (isNull(ids)) return;
    val stack = this0.stack as ItemStack;
    if (!stack.hasTagCompound()) return;
    val traits = stack.getTagCompound().getTagList('Traits', 8);
    var hasOverride = false;
    for i in 0 .. traits.tagCount() {
      if (ids.contains(traits.getStringTagAt(i))) {
        hasOverride = true;
      }
    }
    if (!hasOverride) return;

    val provider = EnergyBridge.capacityOf;
    if (isNull(provider)) return;
    val capacity = provider(stack);
    if (capacity > 0) {
      cir.setReturnValue(capacity);
    }
  }
}
