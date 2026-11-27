#modloaded advanced_smelter
#modloaded thaumicadditions
#loader mixin

import mixin.CallbackInfo;
import mixin.CallbackInfoReturnable;
import native.com.keletu.advanced_smelter.tile.TileAlchemicalSmelterAdvanced;
import native.net.minecraft.block.Block;
import native.net.minecraft.item.ItemStack;
import native.net.minecraft.nbt.NBTTagCompound;
import native.net.minecraft.util.SoundCategory;
import native.org.zeith.thaumicadditions.init.BlocksTAR;
import native.thaumcraft.api.aspects.Aspect;
import native.thaumcraft.api.aspects.AspectHelper;
import native.thaumcraft.api.aspects.AspectList;
import native.thaumcraft.common.lib.SoundsTC;

/*
Advanced Alchemical Smelter rework (issue #676).

Make AAS the ultimate essentia smelter, built around a mithminite smelter core:
- storage 400,000 aspects, heat/power caps 10,000
- heat regen 20.0f -> 4000.0f: 0.5 vis * 4000 = 2000 heat per 5-tick step (8000 heat/s)
- no per-item cooldown: impetus is the binding budget, 500 power1 per 50 ticks = 200 vis/s
- mithminite-tier yield: 1.5x average, flux stays 1.0x (TAR's >1x branch never lowers flux)
- vis is stored as int in NBT: vanilla code uses a short, which corrupts values above 32767
- the grate feeds up to 16 items/tick so low-vis items are not input-bottlenecked
*/
#mixin { targets: 'com.keletu.advanced_smelter.tile.TileAlchemicalSmelterAdvanced' }
zenClass MixinTileAlchemicalSmelterAdvanced {
  #mixin Inject { method: '<init>', at: { value: 'RETURN' } }
  function buffCapacity(ci as CallbackInfo) as void {
    this0.maxVis = 400000;
    this0.maxPower = 10000;
  }

  #mixin Inject { method: 'writeSyncNBT', at: { value: 'RETURN' } }
  function storeVisAsInt(nbt as NBTTagCompound, cir as CallbackInfoReturnable) as void {
    nbt.setInteger('vis', this0.vis);
  }

  #mixin Inject { method: 'readSyncNBT', at: { value: 'RETURN' } }
  function loadVisAsInt(nbt as NBTTagCompound, ci as CallbackInfo) as void {
    if (nbt.hasKey('vis', 3)) this0.vis = nbt.getInteger('vis');
  }

  #mixin ModifyConstant { method: 'func_73660_a', constant: { floatValue: 20.0 } }
  function fasterHeatRegen(value as float) as float {
    return 4000.0f;
  }

  #mixin Overwrite
  function process(stack as ItemStack) as bool {
    if (isNull(stack) || stack.isEmpty()) return false;

    val base = AspectHelper.getObjectAspects(stack) as AspectList;
    if (isNull(base) || base.visSize() <= 0) return false;

    val visSize = base.visSize() as int;
    val maxOutput = visSize * 2;
    if (maxOutput + this0.aspects.visSize() > this0.maxVis) return false;
    if (visSize * 2 > this0.heat) return false;
    if (visSize > this0.power1) return false;

    this0.heat = this0.heat - visSize * 2;
    this0.power1 = this0.power1 - visSize;
    this0.aspects.add(base);

    val rand = this0.world.rand;
    for aspect in base.getAspects() {
      val amount = base.getAmount(aspect) as int;
      if (amount <= 0) continue;

      val threshold = (aspect == Aspect.FLUX ? 1.0 : 1.5) as double;
      var extra = 0;
      for i in 0 .. amount - 1 {
        if (rand.nextFloat() + 1.0 < threshold) extra += 1;
      }
      if (extra > 0) this0.aspects.add(aspect, extra);
    }

    this0.vis = this0.aspects.visSize();
    this0.func_70296_d();
    return true;
  }
}

/*
Uncapped power budget (200 vis/s) still needs enough items entering the
controller: the wooden grate above it moved only 1 item/tick, so low-vis
stacks could not use more than 20 items/s. Feed up to 16 items/tick.
*/
#mixin { targets: 'com.keletu.advanced_smelter.tile.TileChestGrate' }
zenClass MixinTileChestGrate {
  #mixin Overwrite
  function func_73660_a() as void {
    if (isNull(this0.world) || this0.world.isRemote) return;
    val below = this0.world.getTileEntity(this0.getPos().down());
    if (!(below instanceof TileAlchemicalSmelterAdvanced)) return;
    val furnace = below as TileAlchemicalSmelterAdvanced;

    var fed = 0;
    var budget = 16;
    while (budget > 0) {
      var progressed = false;
      for i in 0 .. this0.func_70302_i_() - 1 {
        val stack = this0.func_70301_a(i);
        if (stack.isEmpty()) continue;
        if (!furnace.process(stack)) continue;
        this0.func_70298_a(i, 1);
        fed += 1;
        budget -= 1;
        progressed = true;
        if (budget <= 0) break;
      }
      if (!progressed) break;
    }

    if (fed > 0) {
      this0.world.func_184133_a(null, this0.getPos().down(), SoundsTC.bubble, SoundCategory.BLOCKS, 0.2f, 1.0f + this0.world.rand.nextFloat() * 0.4f);
    }
  }
}

/*
Require a mithminite smelter as the center of the construct instead of the basic smelter.
Both the dust-trigger receipt and the Thaumonomicon blueprint read this field in init.
*/
#mixin { targets: 'com.keletu.advanced_smelter.AdvancedEssentiaSmelterMod' }
zenClass MixinAdvancedEssentiaSmelterMod {
  #mixin ModifyExpressionValue
  #{
  #  method: 'init',
  #  at: {
  #    value: 'FIELD',
  #    target: 'Lthaumcraft/api/blocks/BlocksTC;smelterBasic:Lnet/minecraft/block/Block;',
  #    opcode: 178
  #  }
  #}
  function mithminiteCore(original as Block) as Block {
    val mithminite = BlocksTAR.MITHMINITE_SMELTER as Block;
    if (isNull(mithminite)) return original;
    return mithminite;
  }
}
