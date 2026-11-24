#modloaded armoryexpansion tconstruct
#loader mixin

import native.slimeknights.tconstruct.library.TinkerRegistry;
import native.slimeknights.tconstruct.library.materials.Material;
import native.slimeknights.tconstruct.library.traits.ITrait;
import native.org.softc.armoryexpansion.common.integration.aelib.plugins.general.traits.TraitHolder;

/*
  ArmoryExpansion's MaterialTraits.registerTinkersMaterialTraits calls
  Material.addTrait without checking whether the material already has that
  trait on that part (unlike ArmorStatsRegistration, which checks getStats).
  When TConEvo overrides a material such as conductive_iron and registers
  magnetic1_armor before armoryexpansion-conarm runs init(), ArmoryExpansion
  re-adds magnetic1_armor from the bundled conarm-traits.json and triggers
  FATAL errors in TinkerRegistry.checkMaterialTrait. Skip already-present traits.
*/
#mixin { targets: 'org.softc.armoryexpansion.common.integration.aelib.plugins.general.traits.MaterialTraits' }
zenClass MixinMaterialTraits {
  #mixin Overwrite
  function registerTinkersMaterialTraits(canRegister as bool) as bool {
    val material = TinkerRegistry.getMaterial(this0.getIdentifier()) as Material;
    if (isNull(material) || material.identifier == 'unknown' || !canRegister) {
      return false;
    }
    if (isNull(this0.getTraits())) return false;
    val traits = this0.getTraits() as [TraitHolder];
    for holder in traits {
      if (isNull(holder)) continue;
      if (isNull(holder.getTraitNames())) continue;
      val names = holder.getTraitNames() as [string];
      val part = holder.getTraitPart();
      for name in names {
        val trait = TinkerRegistry.getTrait(name) as ITrait;
        if (!isNull(trait) && !material.hasTrait(trait.getIdentifier(), part)) {
          material.addTrait(trait, part);
        }
      }
    }
    TinkerRegistry.integrate(material);
    return !traits.isEmpty();
  }
}
