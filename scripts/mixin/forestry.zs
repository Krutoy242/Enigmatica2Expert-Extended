#modloaded forestry
#loader mixin

import native.forestry.api.recipes.ISqueezerManager;
import native.forestry.api.recipes.IFermenterRecipe;
import native.forestry.core.config.Config;
import native.forestry.core.utils.ItemStackUtil;
import native.java.util.Random;
import native.net.minecraft.item.ItemStack;
import mixin.CallbackInfoReturnable;

/*
Remove ~1500 [Squeezer] (forestry) capsule recipes,
when forestry cans and capsules filled/squeezed with every liquid in game.
*/
#mixin { targets: 'forestry.core.ModuleFluids' }
zenClass MixinModuleFluids {
  #mixin Redirect
  #{
  #  method: 'doInit',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lforestry/api/recipes/ISqueezerManager;addContainerRecipe(ILnet/minecraft/item/ItemStack;Lnet/minecraft/item/ItemStack;F)V'
  #  }
  #}
  function removeRecipe(manager as ISqueezerManager, timePerItem as int, emptyContainer as ItemStack, remnants as ItemStack, chance as float) as void {
    // NO-OP
  }
}

/*
Remove default no-fermentated recipe flood
for better performance and less HEI junk.
Also reject every Biomass recipe except [Plantball] and [Bio Chaff]
so only the reworked recipes reach the tank fluid filters.
*/
#mixin { targets: 'forestry.factory.recipes.FermenterRecipeManager' }
zenClass MixinFermenterRecipeManager {
  #mixin Inject
  #{
  #  method: 'addRecipe(Lforestry/api/recipes/IFermenterRecipe;)Z',
  #  at: { value: 'HEAD' },
  #  cancellable: true
  #}
  function removeRecipe(recipe as IFermenterRecipe, cir as CallbackInfoReturnable) as void {
    if (recipe.fermentationValue <= 0) {
      cir.setReturnValue(false);
      return;
    }

    val output = recipe.output;
    if (isNull(output) || output.getName() != 'biomass') return;

    val resource = recipe.resource;
    if (isNull(resource) || resource.isEmpty()) {
      cir.setReturnValue(false);
      return;
    }

    val item = resource.getItem();
    val id = isNull(item) ? '' : item.getRegistryName().toString();
    val meta = resource.getMetadata();
    if (id == 'ic2:crafting' && (meta == 20 || meta == 21)) return;

    cir.setReturnValue(false);
  }
}

/*
Buffer three full operations of [Bio Chaff] in Honey (10,000 mB each)
so an unpiped product tank does not stall the Fermenter.
*/
#mixin { targets: 'forestry.factory.tiles.TileFermenter' }
zenClass MixinTileFermenter {
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 10000, ordinal: 1 } }
  function increaseProductTank(value as int) as int {
    return 32000;
  }
}

#mixin { targets: 'forestry.factory.tiles.TileRaintank' }
zenClass MixinTileRainTank {
  #mixin Static
  #mixin ModifyConstant { method: '<clinit>', constant: { intValue: 10 } }
  function increaseFluidPerOperation(value as int) as int {
    return 500000;
  }

  #mixin ModifyConstant { method: 'dumpFluidBelow', constant: { intValue: 50 } }
  function dumpBelowPerOperation(value as int) as int {
    return 50000;
  }

  #mixin ModifyConstant { method: 'updateServerSide', constant: { intValue: 20 } }
  function descreaseInterval(value as int) as int {
    return 5;
  }

  #mixin ModifyConstant { method: '<init>', constant: { intValue: 30000 } }
  function increaseCapacity(value as int) as int {
    return 500000000;
  }
}

/*
Blaze Tubes rework
Increase speed and power usage
*/
#mixin { targets: 'forestry.factory.ModuleFactory' }
zenClass MixinModuleFactory {
  #mixin ModifyConstant { method: 'doInit', constant: { doubleValue: 0.125 } }
  function increaseSpeedEmeraldTube(value as double) as double { return 1.0; }

  // #mixin ModifyConstant {method: "doInit", constant: {floatValue: 0.05}}
  // function increasePowerEmeraldTube(value as float) as float { return 0.05f; }

  #mixin ModifyConstant { method: 'doInit', constant: { doubleValue: 0.25 } }
  function increaseSpeedBlazeTube(value as double) as double { return 5.0; }

  // #mixin ModifyConstant {method: "doInit", constant: {floatValue: 0.10}}
  // function increasePowerBlazeTube(value as float) as float { return 0.15f; }
}

/*
Fix JEI wood pile recipe showing hardcoded 9 instead of Config.charcoalAmountBase.
When charcoalAmountBase is increased, JEI still showed 9 + wall bonus.
*/
#mixin { targets: 'forestry.arboriculture.charcoal.jei.CharcoalPileWallWrapper' }
zenClass MixinCharcoalPileWallWrapper {
  #mixin ModifyConstant { method: 'getIngredients', constant: { intValue: 9 } }
  function syncCharcoalAmountWithConfig(value as int) as int {
    return Config.charcoalAmountBase;
  }
}

/*
Loonium butterfly loot override (scoop interaction replacement)
*/
#mixin { targets: 'forestry.lepidopterology.entities.EntityButterfly' }
zenClass MixinEntityButterfly {
  #mixin Inject { method: 'func_184645_a', at: { value: 'HEAD' }, cancellable: true }
  function butterflyLooniumDrop(
    player as native.net.minecraft.entity.player.EntityPlayer,
    hand as native.net.minecraft.util.EnumHand,
    ci as mixin.CallbackInfoReturnable
  ) as void {
    val stack = player.getHeldItem(hand);

    if (!(stack.getItem() instanceof native.forestry.api.core.IToolScoop)) return;

    val entity = this0;

    if (entity.getEntityData().hasKey('botania:looniumItemStackToDrop')) {
      val cmp = entity.getEntityData().getCompoundTag('botania:looniumItemStackToDrop');
      val item = ItemStack(cmp);

      entity.world.spawnEntity(native.net.minecraft.entity.item.EntityItem(entity.world, entity.posX, entity.posY, entity.posZ, item));

      entity.setDead();

      ci.setReturnValue(true);
      ci.cancel();
    }
  }
}

/*
Fix wax cast durability consumption:
Consume 1 durability per craft operation instead of per output item,
and respect Unbreaking enchantments and {Unbreakable: 1b}.
*/
#mixin { targets: 'forestry.apiculture.items.ItemWaxCast' }
zenClass MixinItemWaxCast {
  static RAND as Random = Random();

  #mixin Overwrite
  function planUsed(plan as ItemStack, result as ItemStack) as ItemStack {
    if (plan.attemptDamageItem(1, RAND, null) || plan.getItemDamage() >= plan.getMaxDamage()) {
      return ItemStack.EMPTY;
    }
    return plan;
  }
}

/*
Allow enchanted and unbreakable wax casts in the fabricator plan slot.
Forestry's isPlan previously used isIdenticalItemIgnoreCaps which rejected
any plan with NBT when recipes were registered without NBT.
*/
#mixin { targets: 'forestry.factory.recipes.FabricatorRecipeManager' }
zenClass MixinFabricatorRecipeManager {
  #mixin Static
  #mixin Redirect
  #{
  #  method: 'isPlan',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lforestry/core/utils/ItemStackUtil;isIdenticalItemIgnoreCaps(Lnet/minecraft/item/ItemStack;Lnet/minecraft/item/ItemStack;)Z'
  #  }
  #}
  function allowTaggedPlan(lhs as ItemStack, rhs as ItemStack) as bool {
    return ItemStackUtil.isCraftingEquivalent(lhs, rhs);
  }
}

/*
Speed up Forestry Analyzer to process 1 individual per 5-tick poll
after removing Requious Advanced Analyzer.
*/
#mixin { targets: 'forestry.core.tiles.TileAnalyzer' }
zenClass MixinTileAnalyzer {
  #mixin ModifyConstant { method: 'moveSpecimenToAnalyzeSlot', constant: { intValue: 125 } }
  function speedUpAnalysis(value as int) as int {
    return 1;
  }
}

/*
Allow NBT enchantment glint ({ ench: [...] }) on Forestry genetic items,
so JEI preview saplings can carry Random Things enchantmentColor tints.
ItemGE#hasEffect normally ignores NBT and only asks the species.
*/
#mixin { targets: 'forestry.core.genetics.ItemGE' }
zenClass MixinItemGE {
  #mixin ModifyReturnValue { method: 'func_77636_d', at: { value: 'RETURN' } }
  function allowEnchantmentGlint(orig as bool, stack as ItemStack) as bool {
    if (orig) return true;
    if (stack.isEmpty() || !stack.hasTagCompound()) return false;
    return stack.getTagCompound().getTagList('ench', 10).tagCount() > 0;
  }
}
