#modloaded ic2
#loader mixin

import mixin.CallbackInfoReturnable;
import native.ic2.api.crops.CropCard;
import native.ic2.api.crops.ICropTile;
import native.ic2.core.item.tool.EntityMiningLaser;
import native.ic2.core.crop.cropcard.CropWeed;
import native.ic2.core.crop.cropcard.GenericCropCard;
import native.ic2.core.recipe.ScrapboxRecipeManager;
import native.ic2.core.util.StackUtil;
import native.java.util.Random;
import native.net.minecraft.entity.player.EntityPlayer;
import native.net.minecraft.item.ItemStack;
import native.net.minecraft.util.EnumActionResult;
import native.net.minecraft.util.EnumFacing;
import native.net.minecraft.util.EnumHand;
import native.net.minecraft.util.math.BlockPos;
import native.net.minecraft.world.World;

#mixin { targets: 'ic2.core.block.wiring.TileEntityChargepadBatBox' }
zenClass MixinTileEntityChargePadBatBox {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 40000 } }
  function buffEnergy(value as int) as int {
    return 160000;
  }
}

#mixin { targets: 'ic2.core.block.wiring.TileEntityChargepadCESU' }
zenClass MixinTileEntityChargePadCESU {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 300000 } }
  function buffEnergy(value as int) as int {
    return 600000;
  }
}

#mixin { targets: 'ic2.core.block.wiring.TileEntityChargepadMFE' }
zenClass MixinTileEntityChargePadMFE {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 4000000 } }
  function buffEnergy(value as int) as int {
    return 8000000;
  }
}

#mixin { targets: 'ic2.core.block.wiring.TileEntityChargepadMFSU' }
zenClass MixinTileEntityChargePadMFSU {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 40000000 } }
  function buffEnergy(value as int) as int {
    return 80000000;
  }
}

#mixin { targets: 'ic2.core.block.wiring.TileEntityElectricBatBox' }
zenClass MixinTileEntityElectricBatBox {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 40000 } }
  function buffEnergy(value as int) as int {
    return 160000;
  }
}

#mixin { targets: 'ic2.core.block.wiring.TileEntityElectricCESU' }
zenClass MixinTileEntityElectricCESU {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 300000 } }
  function buffEnergy(value as int) as int {
    return 600000;
  }
}

#mixin { targets: 'ic2.core.block.wiring.TileEntityElectricMFE' }
zenClass MixinTileEntityElectricMFE {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 4000000 } }
  function buffEnergy(value as int) as int {
    return 8000000;
  }
}

#mixin { targets: 'ic2.core.block.wiring.TileEntityElectricMFSU' }
zenClass MixinTileEntityElectricMFSU {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { intValue: 40000000 } }
  function buffEnergy(value as int) as int {
    return 80000000;
  }
}

#mixin { targets: 'ic2.core.crop.TileEntityCrop' }
zenClass MixinTileEntityCrop {
  #mixin Redirect
  #{
  #  method: 'performTick',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/api/crops/CropCard;getGrowthDuration(Lic2/api/crops/ICropTile;)I'
  #  }
  #}
  function growFaster(crop as CropCard, tile as ICropTile) as int {
    return crop.getGrowthDuration(tile) / 10;
  }

  //Expose private method for thaumcraft spell scripts/mods/thaumcraft/spellCreation/spellCrossbreed.zs
  function attemptCrossingPublic() as bool {
    return this0.attemptCrossing();
  }

  /*
    Fixes item duplication and illegal stack-size bugs in TileEntityCrop#performHarvest().
    Most CropCard implementations cache the ItemStack returned by getGains(). The original code
    passes that cached stack directly to StackUtil.incSize(), which mutates it in-place, so every
    subsequent harvest receives an already-inflated stack and grows it further (exponential duping).
    Once the size exceeds the item's max stack limit, inventories silently truncate the overflow,
    causing item loss. We intercept every incSize() call inside TileEntityCrop (method wildcard "*"
    is safe because this class only calls it in performHarvest() and its synthetic lambda helpers),
    operate on a detached copy, and clamp the result to getMaxStackSize().
  */
  #mixin WrapOperation
  #{
  #  method: '*',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/util/StackUtil;incSize(Lnet/minecraft/item/ItemStack;)Lnet/minecraft/item/ItemStack;'
  #  }
  #}
  function safeIncSize(drop as ItemStack, original as mixin.Operation) as ItemStack {
    val copy = drop.copy();
    val result = original.call(copy) as ItemStack;
    if (result.count > result.maxStackSize) {
      result.setCount(result.maxStackSize);
    }
    return result;
  }

  /*
    Makes crops always scanned by default, removing need in scanner
  */
  #mixin ModifyReturnValue { method: 'getScanLevel', at: { value: 'RETURN' } }
  function alwaysFullyScanned(value as int) as int {
    return 4;
  }

  /*
    Seed bags must not replace an already planted crop: tryPlantIn() only checked the
    incoming crop card, then called reset() and silently deleted the existing plant
    (with its genome) without dropping its seed. Reachable by right-clicking an immature
    crop (manual harvest returns false) or by sneak-right-clicking any crop, because a
    sneaking click skips TileEntityCrop.rightClick() entirely.
  */
  #mixin Inject { method: 'tryPlantIn', at: { value: 'HEAD' }, cancellable: true }
  function preventOverwrite(crop as CropCard, size as int, statGr as int, statGa as int, statRe as int, scan as int, cir as CallbackInfoReturnable) as void {
    if (!isNull(this0.getCrop())) {
      cir.setReturnValue(false);
    }
  }

  /*
    Seed drops from pick() (left click on a plant, block break, farmland removed under it) stop
    being a lottery once the plant has actually grown: a crop past its planting size always
    yields at least one seed bag, so a bred genome can no longer be lost.
    A freshly planted crop starts at size 1 (both tryPlantIn() and reset() force it) and keeps
    the vanilla behaviour completely — plant a seed and immediately break it and it may well
    give nothing back.
    Vanilla rolls a second seed only for a crop that is already harvest-ready, so
    canBeHarvested() is forced to true for every grown crop — the "not grown yet" branch is
    then skipped and both rolls below are reached, which also lets the growth phase influence
    the second seed for every crop.
    Weeds are deliberately left out: their canBeHarvested() stays false, so they keep the
    vanilla branch and their old, mostly empty seed chance.
  */
  #mixin Redirect
  #{
  #  method: 'pick',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/api/crops/CropCard;canBeHarvested(Lic2/api/crops/ICropTile;)Z'
  #  }
  #}
  function rollBothSeedsWhenGrown(crop as CropCard, tile as ICropTile) as bool {
    if (crop instanceof CropWeed || tile.getCurrentSize() <= 1) return crop.canBeHarvested(tile);
    return true;
  }

  /*
    First seed — guaranteed, but only for a grown crop. Both rolls are `nextFloat() <= chance`,
    so a redirected 0.0F always passes the test and 1000.0F (far above the highest chance
    vanilla can compute) never does. The size check is repeated here because a crop card could
    report canBeHarvested() at size 1 on its own. Not reached for weeds.
  */
  #mixin Redirect
  #{
  #  method: 'pick',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Ljava/util/Random;nextFloat()F',
  #    ordinal: 0
  #  }
  #}
  function dropFirstSeedWhenGrown(rand as Random) as float {
    if (this0.getCurrentSize() <= 1) return rand.nextFloat();
    return 0.0f;
  }

  /*
    Second seed — exponentially rare.
    quality = (statGrowth + statGain + statResistance) / 93 * currentSize / maxSize, i.e. 0..1
    chance  = 1000 ^ (quality - 1): 0.1% at the very bottom, ~3% for an average full grown
    crop, 100% for a perfect 31/31/31 one at full size. 1000.0 is the steepness knob.
  */
  #mixin Redirect
  #{
  #  method: 'pick',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Ljava/util/Random;nextFloat()F',
  #    ordinal: 1
  #  }
  #}
  function rarelyDropSecondSeed(rand as Random) as float {
    val stats = this0.getStatGrowth() + this0.getStatGain() + this0.getStatResistance();
    val phase = this0.getCurrentSize() as double / this0.getCrop().getMaxSize() as double;
    var quality = stats as double / 93.0 * phase;
    if (quality > 1.0) quality = 1.0;
    if (rand.nextFloat() as double < pow(1000.0, quality - 1.0)) return 0.0f;
    return 1000.0f;
  }
}

#mixin { targets: 'ic2.core.item.ItemCropSeed' }
zenClass MixinItemCropSeed {
  /*
    Seed bags with the same crop, stats and scan level stack up to 64.
    Kept in this mixin on purpose: consumeOneFromHand() below is what makes planting
    consume a single bag instead of wiping the whole slot, so the two cannot drift apart.
  */
  #mixin Static
  #mixin ModifyArg
  #{
  #  method: '<init>',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/item/ItemCropSeed;func_77625_d(I)Lnet/minecraft/item/Item;'
  #  },
  #  index: 0
  #}
  function allowStacking(maxStackSize as int) as int {
    return 64;
  }

  /*
    Vanilla IC2 consumes a planted seed bag by clearing the whole selected main-hand slot
    instead of taking one item from the hand that was actually used. Planting from the
    off-hand therefore deleted the main-hand item and kept the seed (infinite dupe), and
    any seed bag stack larger than one would be wiped on a single planting.
    Injected at the slot-clearing call, which only runs in survival after a successful
    tryPlantIn(), so consuming exactly one seed and returning SUCCESS is equivalent.
  */
  #mixin Inject
  #{
  #  method: 'func_180614_a',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/util/NonNullList;set(ILjava/lang/Object;)Ljava/lang/Object;'
  #  },
  #  cancellable: true
  #}
  function consumeOneFromHand(
    player as EntityPlayer,
    world as World,
    pos as BlockPos,
    hand as EnumHand,
    side as EnumFacing,
    hitX as float,
    hitY as float,
    hitZ as float,
    cir as CallbackInfoReturnable
  ) as void {
    StackUtil.consumeOrError(player, hand, 1);
    cir.setReturnValue(EnumActionResult.SUCCESS);
  }
}

#mixin { targets: 'ic2.core.item.tool.ItemCropnalyzer' }
zenClass MixinItemCropnalyzer {
  #mixin Redirect
  #{
  #  method: 'onItemUseFirst',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/api/crops/CropCard;getGrowthDuration(Lic2/api/crops/ICropTile;)I'
  #  }
  #}
  function showGrowFasterInfo(cropCard as CropCard, tile as ICropTile) as int {
    return cropCard.getGrowthDuration(tile) / 10;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropBaseMetalCommon' }
zenClass MixinCropBaseMetalCommon {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: [{ intValue: 2000 }, { intValue: 800 }] }
  function growFaster(value as int) as int {
    return value / 5;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropBaseMetalUncommon' }
zenClass MixinCropBaseMetalUncommon {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: [{ intValue: 2200 }, { intValue: 750 }] }
  function growFaster(value as int) as int {
    return value / 5;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropBaseMushroom' }
zenClass MixinCropBaseMushroom {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: { intValue: 200 } }
  function growFaster(value as int) as int {
    return value / 2;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropCocoa' }
zenClass MixinCropCocoa {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: [{ intValue: 900 }, { intValue: 400 }] }
  function growFaster(value as int) as int {
    return value / 5;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropColorFlower' }
zenClass MixinCropColorFlower {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: [{ intValue: 600 }, { intValue: 400 }] }
  function growFaster(value as int) as int {
    return value / 2;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropEating' }
zenClass MixinCropEating {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: { floatValue: 1.0 } }
  function growFaster(value as float) as float {
    return 0.2f;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropHops' }
zenClass MixinCropHops {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: { intValue: 600 } }
  function growFaster(value as int) as int {
    return 100;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropRedWheat' }
zenClass MixinCropRedWheat {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: { intValue: 600 } }
  function growFaster(value as int) as int {
    return 200;
  }
}

#mixin { targets: 'ic2.core.crop.cropcard.CropVenomilia' }
zenClass MixinCropVenomilia {
  #mixin ModifyConstant { method: 'getGrowthDuration', constant: [{ intValue: 600 }, { intValue: 400 }] }
  function growFaster(value as int) as int {
    return value / 4;
  }
}

#mixin { targets: 'ic2.core.crop.IC2Crops' }
zenClass MixinIC2Crops {
  #mixin Static
  #mixin Redirect
  #{
  #  method: 'registerCrops',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/crop/cropcard/GenericCropCard;register()Lic2/core/crop/cropcard/GenericCropCard;'
  #  },
  #  slice: {
  #    from: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 3
  #    },
  #    to: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 4
  #    }
  #  }
  #}
  function modifyCorpsePlant(crop as GenericCropCard) as GenericCropCard {
    return crop.setGrowthSpeed(150).register();
  }

  #mixin Static
  #mixin Redirect
  #{
  #  method: 'registerCrops',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/crop/cropcard/GenericCropCard;register()Lic2/core/crop/cropcard/GenericCropCard;'
  #  },
  #  slice: {
  #    from: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 4
  #    },
  #    to: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 5
  #    }
  #  }
  #}
  function modifyCreeperWeed(crop as GenericCropCard) as GenericCropCard {
    return crop.setGrowthSpeed(200).register();
  }

  #mixin Static
  #mixin ModifyConstant
  #{
  #  method: 'registerCrops',
  #  constant: { intValue: 900 },
  #  slice: {
  #    from: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 6
  #    },
  #    to: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 7
  #    }
  #  }
  #}
  function modifyEggPlant(value as int) as int {
    return 100;
  }

  #mixin Static
  #mixin ModifyConstant
  #{
  #  method: 'registerCrops',
  #  constant: { intValue: 1500 },
  #  slice: {
  #    from: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 8
  #    },
  #    to: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 9
  #    }
  #  }
  #}
  function modifyMeatRose(value as int) as int {
    return 50;
  }

  #mixin Static
  #mixin ModifyConstant
  #{
  #  method: 'registerCrops',
  #  constant: { intValue: 900 },
  #  slice: {
  #    from: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 9
  #    },
  #    to: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 10
  #    }
  #  }
  #}
  function modifyMilkWart(value as int) as int {
    return 300;
  }

  #mixin Static
  #mixin Redirect
  #{
  #  method: 'registerCrops',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/crop/cropcard/GenericCropCard;register()Lic2/core/crop/cropcard/GenericCropCard;'
  #  },
  #  slice: {
  #    from: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 11
  #    },
  #    to: {
  #      value: 'INVOKE',
  #      target: 'Lic2/core/crop/cropcard/GenericCropCard;create(Ljava/lang/String;)Lic2/core/crop/cropcard/GenericCropCard;',
  #      ordinal: 13
  #    }
  #  }
  #}
  function modifySlimePlantAndSpidernip(crop as GenericCropCard) as GenericCropCard {
    return crop.setGrowthSpeed(300).register();
  }
}

#mixin { targets: 'ic2.core.item.tfbp.Tfbp$TfbpType' }
zenClass MixinTfbpType {
  #mixin Static
  #mixin ModifyConstant
  #{
  #  method: '<clinit>',
  #  constant: [
  #    { doubleValue: 2000.0 },
  #    { doubleValue: 4000.0 },
  #    { doubleValue: 2500.0 },
  #    { doubleValue: 3000.0 },
  #    { doubleValue: 8000.0 }
  #  ]
  #}
  function decreaseConsumption(value as double) as double {
    return value / 20.0;
  }
}

#mixin { targets: 'ic2.core.item.tool.EntityMiningLaser' }
zenClass MixinEntityMiningLaser {
  #mixin ModifyConstant { method: 'explode', constant: { 'floatValue': 5.0 } }
  function modifyExplodeValue0(value as float) as float {
    return 3.5f;
  }

  #mixin ModifyConstant { method: 'explode', constant: { 'floatValue': 0.85 } }
  function modifyExplodeValue1(value as float) as float {
    return 1.0f;
  }

  #mixin ModifyConstant { method: 'explode', constant: { 'floatValue': 0.55 } }
  function modifyExplodeValue2(value as float) as float {
    return 0.0f;
  }

  #mixin Redirect
  #{
  #  method: 'hitEntity',
  #  at: {
  #    value: 'FIELD',
  #    target: 'Lic2/core/item/tool/EntityMiningLaser;power:F',
  #    opcode: 180,
  #    ordinal: 1
  #  }
  #}
  function modifyExplodeValue2(item as EntityMiningLaser) as float {
    return 5.0f;
  }
}

#mixin { targets: 'ic2.core.item.tool.ItemToolMiningLaser' }
zenClass MixinItemToolMiningLaser {
  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { 'intValue': 300000 } }
  function increaseMaxCharge(value as int) as int {
    return 20000000;
  }

  #mixin Static
  #mixin ModifyConstant { method: '<init>', constant: { 'intValue': 512 } }
  function increaseTransferLimit(value as int) as int {
    return 10000000;
  }

  #mixin ModifyConstant { method: 'func_77659_a', constant: { 'intValue': 1250 } }
  function increaseEnergyConsumption0(value as int) as int {
    return 20000;
  }

  #mixin ModifyConstant { method: 'func_77659_a', constant: { 'intValue': 100 } }
  function increaseEnergyConsumption1(value as int) as int {
    return 5000;
  }

  #mixin ModifyConstant { method: 'func_77659_a', constant: { 'intValue': 5000 } }
  function increaseEnergyConsumption2(value as int) as int {
    return 30000;
  }

  #mixin ModifyConstant { method: 'func_77659_a', constant: { 'intValue': 2500 } }
  function increaseEnergyConsumption3(value as int) as int {
    return 30000;
  }

  #mixin ModifyConstant { method: 'func_77659_a', constant: { 'intValue': 10000 } }
  function increaseEnergyConsumption4(value as int) as int {
    return 500000;
  }

  #mixin ModifyConstant { method: 'func_77659_a', constant: { 'intValue': 7500 } }
  function increaseEnergyConsumption5(value as int) as int {
    return 0;
  }
}

#mixin { targets: 'ic2.core.item.ItemBatteryChargeHotbar' }
zenClass MixinItemBatteryChargeHotbar {
  #mixin Static
  #mixin ModifyArg
  #{
  #  method: '<init>',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/item/ItemBattery;<init>(Lic2/core/ref/ItemName;DDI)V'
  #  },
  #  index: 1
  #}
  function buffMaxCharge(value as double) as double {
    return value * 2.0;
  }

  #mixin Static
  #mixin ModifyArg
  #{
  #  method: '<init>',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/item/ItemBattery;<init>(Lic2/core/ref/ItemName;DDI)V'
  #  },
  #  index: 2
  #}
  function buffTransferLimit(value as double) as double {
    return value * 10.0;
  }
}

/*
Remove UU-values calculating on game load
Fix strange bug, when predefined values was rewritten with wrong ones.
Also, this would remove some small UU recipes, like wooden slabs or buttons.
*/
#mixin { targets: 'ic2.core.uu.UuIndex' }
zenClass MixinUuIndex {
  #mixin Overwrite
  function init() as void {
    // NO-OP
  }
}

/*
When an item has no UU-value of its own, `UuGraph.find()` falls back to
"same Item, nearest metadata" and happily returns a *different* variant.
Scanning [Matter Fabricator] (ic2:te:61) recorded [Miner] (ic2:te:60) instead.
Since MixinUuIndex above drops automatic UU calculation, such gaps are common.
Keep the fuzzy fallback only for damageable items, where metadata is durability
and resolving to the pristine variant is the intended behaviour.
*/
#mixin { targets: 'ic2.core.uu.UuGraph' }
zenClass MixinUuGraph {
  #mixin Static
  #mixin ModifyReturnValue
  #{
  #  method: 'find(Lnet/minecraft/item/ItemStack;)Lnet/minecraft/item/ItemStack;',
  #  at: { value: 'RETURN' }
  #}
  function rejectOtherVariant(found as ItemStack, request as ItemStack) as ItemStack {
    if (found.isEmpty() || request.getItem().isDamageable()) return found;
    if (found.getItemDamage() == request.getItemDamage()) return found;
    return StackUtil.emptyStack;
  }
}

#mixin { targets: 'ic2.core.recipe.ScrapboxRecipeManager' }
zenClass MixinScrapboxRecipeManager {
  #mixin Redirect
  #{
  #  method: 'addBuiltinDrops',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lic2/core/recipe/ScrapboxRecipeManager;addDrop(Lnet/minecraft/item/ItemStack;F)V'
  #  }
  #}
  function removeWrongOutput(manager as ScrapboxRecipeManager, item as ItemStack, chance as float) as void {
    if (item.item.registryName.namespace == 'ic2' && (
      item.item.registryName.path == 'dust'
      || item.item.registryName.path == 'resource'
    )) {
      return;
    }
    manager.addDrop(item, chance);
  }
}

#mixin { targets: 'ic2.core.item.tool.ItemSprayer' }
zenClass MixinItemSprayer {
  #mixin ModifyConstant { method: 'getMaxFoamBlocks', constant: { intValue: 10 } }
  function increaseMaxFoamBlocks(value as int) as int {
    return 32;
  }
}
