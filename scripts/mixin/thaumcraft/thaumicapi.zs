#modloaded thaumicapi
#loader mixin

/*
 * ThaumicAPI 1.3.1 has an inverted comparison in
 * InfusionAltarAugments.addInfusionAugmentBlock (`costMod > -0.5f` instead of
 * `<`), causing vanilla `matrix_cost` (-0.02) and `matrix_speed` (+0.01) to
 * log errors and clamp to -0.5f. Replacing both `-0.5f` constants with 100.0f
 * bypasses the inverted `> -0.5f` check in 1.3.1.
 * WARNING: REMOVE on ThaumicAPI >= 1.3.2 — once upstream fixes `>` to `<`,
 * this mixin will still match `-0.5f` and silently clamp all augments to 100.0f!
 */
#mixin { targets: 'com.invadermonky.thaumicapi.infusion.augments.InfusionAltarAugments' }
zenClass MixinInfusionAltarAugments {
  #mixin Static
  #mixin ModifyConstant { method: 'addInfusionAugmentBlock', constant: { floatValue: -0.5 } }
  function fixInvertedCostClamp(value as float) as float {
    return 100.0f;
  }
}
