#modloaded thaumcraft
#loader mixin

import mixin.CallbackInfo;
import native.java.lang.Math;
import native.net.minecraft.block.Block;
import native.net.minecraft.world.World;
import native.net.minecraftforge.event.world.BlockEvent.HarvestDropsEvent;
import native.thaumcraft.api.blocks.BlocksTC;
import native.thaumcraft.common.lib.enchantment.EnumInfusionEnchantment;
import native.java.lang.Object;

#mixin { targets: 'thaumcraft.common.tiles.devices.TileLampFertility' }
zenClass MixinTileLampFertility {
  #mixin ModifyConstant { method: 'updateAnimals', constant: { intValue: 5 } }
  function speedUpFluxSelfCleansing(value as int) as int {
    return 1;
  }
}

#mixin { targets: 'thaumcraft.common.lib.events.ToolEvents' }
zenClass MixinToolEvents {
  #mixin Static
  #mixin Redirect
  #{
  #  method: 'harvestBlockEvent',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Ljava/util/List;contains(Ljava/lang/Object;)Z',
  #    ordinal: 0
  #  }
  #}
  function buffRefining(list as [Object], obj as Object, event as HarvestDropsEvent) as bool {
    if (obj == EnumInfusionEnchantment.REFINING && (list has obj)) {
      val heldItem = event.harvester.getHeldItem(event.harvester.activeHand);
      scripts.mixin.thaumcraft.shared.Op.doRefining(event, heldItem);
    }
    return false;
  }
}

/*
 * Adjusts vanilla TileInfusionMatrix.getSurroundings() modifiers at RETURN instead of Overwrite
 * so ThaumicAPI's @Redirect on getSurroundings() can inject cleanly.
 * Assumes default ThaumicAPI boost stone modifiers (-0.02 cost / +0.01 speed) and empty
 * `Infusion Altar Augments` override in ThaumicTweaker - Tweaks.cfg.
 * Originally ported from ThaumTweaks by GrigLog (MIT, see LICENSE).
 */
#mixin { targets: 'thaumcraft.common.tiles.crafting.TileInfusionMatrix' }
zenClass MatrixMixin {
  #mixin Inject { method: 'getSurroundings', at: { value: 'RETURN' } }
  function applyPackModifiers(ci as CallbackInfo) as void {
    if (isNull(this0.world) || isNull(this0.pos)) return;
    adjustPillarMaterials();
    adjustBoostStones();
    adjustPedestalMaterials();
    this0.countDelay = Math.max(1, this0.cycleTime / 2);
  }

  function hasAllFourPillars(target as Block) as bool {
    return this0.world.getBlockState(this0.pos.add(-1, -2, -1)).getBlock() == target
      && this0.world.getBlockState(this0.pos.add(1, -2, -1)).getBlock() == target
      && this0.world.getBlockState(this0.pos.add(1, -2, 1)).getBlock() == target
      && this0.world.getBlockState(this0.pos.add(-1, -2, 1)).getBlock() == target;
  }

  function adjustPillarMaterials() as void {
    // Vanilla applies cycleTime -= 1, costMult -= 0.1, stabilityReplenish -= 0.1
    if (hasAllFourPillars(BlocksTC.pillarAncient)) {
      this0.cycleTime += 1;
      this0.costMult -= 0.1f;
    }

    // Vanilla applies cycleTime -= 3, costMult += 0.05, stabilityReplenish += 0.2
    if (hasAllFourPillars(BlocksTC.pillarEldritch)) {
      this0.cycleTime += 1;
      this0.costMult += 0.15f;
    }
  }

  function adjustBoostStones() as void {
    // Vanilla/ThaumicAPI defaults: speed (-1, +0.01), cost (+1, -0.02); pack uses +/-0.1
    val m = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for a in m {
      val b as Block = this0.world.getBlockState(this0.pos.add(a[0], -3, a[1])).getBlock();
      if (b == BlocksTC.matrixSpeed) {
        this0.costMult += 0.09f;
      }
      if (b == BlocksTC.matrixCost) {
        this0.costMult -= 0.08f;
      }
    }
  }

  function adjustPedestalMaterials() as void {
    if (isNull(this0.pedestals)) return;
    // Vanilla applies ancient: -0.01 costMult, eldritch: +0.0025 costMult
    for pedPos in this0.pedestals {
      val block as Block = this0.world.getBlockState(pedPos).getBlock();
      if (block == BlocksTC.pedestalAncient) {
        this0.costMult += 0.007f;
      }
      if (block == BlocksTC.pedestalEldritch) {
        this0.costMult -= 0.0005f;
        this0.stabilityReplenish += 0.01f;
      }
    }
  }
}

#mixin { targets: 'thaumcraft.common.world.ThaumcraftWorldGenerator' }
zenClass MixinThaumcraftWorldGenerator {
  #mixin ModifyExpressionValue
  #{
  #  method: 'generateOres',
  #  at: {
  #    value: 'FIELD',
  #    target: 'Lthaumcraft/common/config/ModConfig$CONFIG_WORLD;generateCrystals:Z',
  #    opcode: 178
  #  }
  #}
  #mixin Local { parameter: 1, type: 'Lnet/minecraft/world/World;', argsOnly: true }
  function doNotGenerateCrystalsInNonMagicDimensions(original as bool, world as World) as bool {
    if (!original) return false;

    val dim = world.provider.dimension as int;
    for d in scripts.lib.dim.Op.tagsMap['MAGIC'] {
      if (d == dim) return true;
    }
    return false;
  }
}
