#modloaded mekanism
#loader mixin

import native.mekanism.api.gas.Gas;
import native.net.minecraft.nbt.NBTTagCompound;

/*
Prevent Mekanism CE 9.12.18 from registering Forge fluid "biomass" before Forestry
even when ReworkedBiofuel=false, which would hijack forestry:fluid.biomass in existing worlds.
MekanismFluids.register() no-arg Gas.registerFluid() ordinals:
  0=Water, 1=SulfuricAcid, 2=Brine, 3=Biomass, 4=Bioethanol (isolated from Forestry "bio.ethanol").
Review ordinals on Mekanism CE upgrades.
*/
#mixin { targets: 'mekanism.common.MekanismFluids' }
zenClass MixinMekanismFluids {
  #mixin Static
  #mixin Redirect
  #{
  #  method: 'register',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lmekanism/api/gas/Gas;registerFluid()Lmekanism/api/gas/Gas;',
  #    ordinal: 3
  #  }
  #}
  function skipBiomassFluidRegistration(gas as Gas) as Gas {
    return gas.setVisible(false);
  }
}

/*
Remove default Log=>PLank recipes
for performance and unification reasons
*/
#mixin { targets: 'mekanism.common.integration.OreDictManager' }
zenClass MixinOreDictManager {
  #mixin Static
  #mixin Redirect
  #{
  #  method: 'init',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lmekanism/common/integration/OreDictManager;addLogRecipes()V'
  #  }
  #}
  function removeLogRecipes() as void {
    // NO-OP
  }
}

/*
Fix crash when NBT is corrupted
*/
#mixin { targets: 'mekanism.common.item.ItemBlockMachine' }
zenClass MixinItemBlockMachine {
  #mixin Redirect
  #{
  #  method: 'getBaseTier',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/nbt/NBTTagCompound;func_74762_e(Ljava/lang/String;)I'
  #  }
  #}
  function fixTierLevel(nbt as NBTTagCompound,key as string) as int {
    return max(0, min(4, nbt.getInteger(key)));
  }
}
