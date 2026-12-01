/*
Saplings -> [Plantball] with Forestry Sappiness.
Real recipe is hidden; visible previews live in scripts/jei/sapling_plantball.zs.
Output is the average Fibonacci value of all 8 saplings, rounded down.
*/
#modloaded forestry ic2 zenutils
#priority 2000
#reloadable

import crafttweaker.item.IIngredient;
import crafttweaker.item.IItemStack;
import native.forestry.api.arboriculture.EnumTreeChromosome;
import native.forestry.api.arboriculture.TreeManager;
import native.net.minecraft.item.ItemStack;

function saplingFib(item as IItemStack) as int {
  val FIB = {
    'forestry.sappinessLowest' : 1,
    'forestry.sappinessLower'  : 1,
    'forestry.sappinessLow'    : 2,
    'forestry.sappinessAverage': 3,
    'forestry.sappinessHigh'   : 5,
    'forestry.sappinessHigher' : 8,
    'forestry.sappinessHighest': 13,
  } as int[string];

  if (isNull(item)) return 1;
  val root = TreeManager.treeRoot;
  if (isNull(root)) return 1;
  val stack = item.native as ItemStack;
  if (!root.isMember(stack)) return 1;
  val tree = root.getMember(stack);
  if (isNull(tree)) return 1;
  val allele = tree.getGenome().getActiveAllele(EnumTreeChromosome.SAPPINESS);
  if (isNull(allele)) return 1;
  return (FIB[allele.getUID()] ?? 1) as int;
}

val S = <ore:treeSapling>;

recipes.addHiddenShaped('sapling_to_plantball', <ic2:crafting:20>, [
  [S.marked('s0'), S.marked('s1'), S.marked('s2')],
  [S.marked('s3'), null as IIngredient, S.marked('s4')],
  [S.marked('s5'), S.marked('s6'), S.marked('s7')],
], function (out, ins, cInfo) {
  var sum = 0;
  for i in 0 .. 8 {
    sum += saplingFib(ins['s' ~ i]);
  }
  return <ic2:crafting:20> * max(1, sum / 8);
}, null);