#modloaded advancedrocketry ic2
#priority -10
#reloadable

import crafttweaker.item.IItemStack;

static chaff as IItemStack = <ic2:crafting:21>;

// Advanced Rocketry Cutting Machine (JEI "SawMill"): 4x Bio Chaff output vs IC2 Macerator.
function addSawChaff(input as IItemStack, outCount as int) as void {
 mods.advancedrocketry.RecipeTweaker.forMachine('CuttingMachine').builder().power(40000).timeRequired(20).input(input).outputItem(chaff * outCount).build();
}

addSawChaff(<ic2:crafting:20> * 1, 4); // Plantball: 1 -> 1 in Macerator
addSawChaff(<minecraft:pumpkin> * 5, 12); // Pumpkin: 5 -> 3 in Macerator
addSawChaff(<minecraft:pumpkin_seeds> * 7, 4); // Pumpkin Seeds: 7 -> 1 in Macerator
addSawChaff(<minecraft:tallgrass:0> * 5, 12); // Shrub: 5 -> 3 in Macerator
addSawChaff(<minecraft:melon> * 10, 4); // Melon: 10 -> 1 in Macerator
addSawChaff(<minecraft:melon_seeds> * 10, 4); // Melon Seeds: 10 -> 1 in Macerator
addSawChaff(<minecraft:melon_block> * 5, 16); // Melon Block: 5 -> 4 in Macerator
addSawChaff(<minecraft:potato> * 10, 12); // Potato: 10 -> 3 in Macerator
addSawChaff(<minecraft:carrot> * 7, 4); // Carrot: 7 -> 1 in Macerator
addSawChaff(<ic2:crop_res:5> * 2, 4); // Weed: 2 -> 1 in Macerator
