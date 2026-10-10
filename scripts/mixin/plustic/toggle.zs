#loader mixin
#modloaded plustic conarm

import native.c4.conarm.lib.tinkering.TinkersArmor;
import native.com.google.common.collect.ImmutableList;
import native.landmaster.plustic.api.Toggle;
import native.net.minecraft.entity.player.EntityPlayer;
import native.net.minecraft.nbt.NBTTagCompound;
import native.net.minecraftforge.common.capabilities.Capability;
import native.slimeknights.tconstruct.library.TinkerRegistry;
import native.slimeknights.tconstruct.library.modifiers.IModifier;
import native.slimeknights.tconstruct.library.utils.TagUtil;

import scripts.mixin.plustic.shared.ToggleBridge;

/*
 Generic bridge that lets a Tinkers *material trait* show up in PlusTiC's
 "Toggle Modifiers" GUI and be switched on/off there.

 Why it is needed: ConArm builds the GUI's armor list from the armor's MODIFIER
 list (ArmorEvents -> getModifiersTagList), while material traits only ever land
 in the TRAITS list — so a material ability is invisible to the GUI. This mixin
 makes every *registered* toggleable armor trait double as a modifier, right
 after ConArm adds the material traits. OnItemBuilding fires on build and on
 every NBT load, and Modifier.apply() is idempotent (it checks the base-modifier
 list), so existing pieces are converted without duplicates.

 "Registered" comes from ToggleBridge (filled by scripts/lib/toggleTraits.zs),
 which is a plain ZenClass because a mixin file cannot call a method that
 another mixin adds.
*/

#mixin { targets: 'c4.conarm.lib.events.ArmoryEvent$OnItemBuilding' }
zenClass MixinArmoryBuildingToggle {
  #mixin Static
  #mixin Inject { method: 'fireEvent', at: { value: 'HEAD' } }
  function attachToggleableTraitModifiers(tag as NBTTagCompound, materials as ImmutableList, armor as TinkersArmor, cir as mixin.CallbackInfoReturnable) as void {
    val registered = ToggleBridge.armorTraitIds;
    if (isNull(registered)) return;
    val ids = registered();
    if (isNull(ids) || ids.length == 0) return;
    val traits = TagUtil.getTraitsTagList(tag);
    if (traits.tagCount() <= 0) return;
    for i in 0 .. traits.tagCount() {
      val id = traits.getStringTagAt(i);
      var isRegistered = false;
      for rid in ids {
        if (rid == id) isRegistered = true;
      }
      if (!isRegistered) continue;
      val trait = TinkerRegistry.getTrait(id);
      if (isNull(trait) || !(trait instanceof IModifier)) continue;
      (trait as IModifier).apply(tag);
    }
  }
}

#mixin { targets: 'landmaster.plustic.api.Toggle' }
zenClass MixinPlusTiCToggleArmor {
  // Armor toggle state lives in a player capability with no public getter.
  #mixin Shadow
  static TOGGLE_ARMOR as Capability;

  // Exposed for normal scripts (scripts/lib/toggleTraits.zs).
  #mixin Static
  function isArmorAbilityDisabled(player as EntityPlayer, identifier as string) as bool {
    if (isNull(player)) return false;
    val cap = player.getCapability(TOGGLE_ARMOR, null);
    if (isNull(cap)) return false;
    val disabled = (cap as Toggle.IToggleArmor).getDisabled();
    if (isNull(disabled)) return false;
    return disabled.contains(identifier);
  }
}
