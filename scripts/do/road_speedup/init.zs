/*
  Speeds up player when walking on specific "road" blocks.
*/

#sideonly client
#reloadable
#priority 2000

import crafttweaker.block.IBlockDefinition;
import crafttweaker.block.IBlockState;
import crafttweaker.item.IItemStack;

zenClass Op {
  var speedupDefinitions as int[IBlockDefinition] = {};
  var speedupConditions  as [function(IBlockState)double] = [] as [function(IBlockState)double];
  zenConstructor() {}

  function addSpeedupBlock(item as IItemStack, multiplier as double) as void {
    return addSpeedupBlock(item, function (state as IBlockState) as double { return multiplier; });
  }

  function addSpeedupBlock(item as IItemStack, checkFn as function(IBlockState)double) as void {
    val blockDef = item.asBlock().definition;
    val idx = speedupConditions.length;
    speedupConditions += checkFn;
    speedupDefinitions[blockDef] = idx;
  }
}
static op as Op = Op();
