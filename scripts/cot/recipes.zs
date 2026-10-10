#modloaded tconstruct mechanics inworldcrafting tconstruct extendedcrafting thaumcraft
#reloadable

import crafttweaker.item.IIngredient;
import crafttweaker.item.IItemStack;

furnace.setFuel(<contenttweaker:conglomerate_of_coal>, 240000);
furnace.setFuel(<contenttweaker:blasted_coal>, 240000);
furnace.setFuel(<contenttweaker:empowered_phosphor>, 1000000);
furnace.setFuel(<contenttweaker:saturated_phosphor>, 1500000);

// Tallow into biomass
scripts.process.compress(<ore:tallow> * 64, <contenttweaker:compressed_tallow>, 'except: compressor');
scripts.process.melt(<ore:tallow>, <liquid:biomass> * 20);
scripts.process.melt(<contenttweaker:compressed_tallow>, <liquid:biomass> * 1280);

// Remake usage of new dusts
utils.compact(<contenttweaker:dust_tiny_gold>, <thermalfoundation:material:1>);
utils.compact(<contenttweaker:dust_tiny_silver>, <thermalfoundation:material:66>);

// Some compressed blocks
utils.compact(<thermalfoundation:material:771>, <contenttweaker:block_sulfur>);
utils.compact(<contenttweaker:block_sulfur>, <contenttweaker:compressed_block_sulfur>);
utils.compact(<ore:cropPumpkin>, <contenttweaker:compressed_pumpkin>);
utils.compact(<contenttweaker:compressed_pumpkin>, <contenttweaker:compressed_pumpkin_double>);

// Compressed string
utils.compact(<minecraft:string>, <contenttweaker:compressed_string>);
utils.compact(<contenttweaker:compressed_string>, <contenttweaker:compressed_string_double>);
craft.remake(<exnihilocreatio:item_mesh:1>, ['pretty',
  '  s  ',
  's s s',
  '  s  '], {
  s: <ore:string>, // String
});

// Compressed
val B = <ore:stoneBasalt>;
recipes.addShapeless(<contenttweaker:compressed_basalt>, [B, B, B, B, B, B, B, B, B]);
recipes.addShapeless((<chisel:basalt2:7> ?? <quark:basalt>) * 9, [<contenttweaker:compressed_basalt>]);
utils.compact(<contenttweaker:compressed_basalt>, <contenttweaker:compressed_basalt_double>);

val C = <biomesoplenty:coral:*>;
recipes.addShapeless(<contenttweaker:compressed_coral>, [C, C, C, C, C, C, C, C, C]);
recipes.addShapeless(<biomesoplenty:coral> * 9, [<contenttweaker:compressed_coral>]);
scripts.jei.crafting_hints.add1to1(<contenttweaker:compressed_coral>, <randomthings:biomestone>);

// Molten Cheese
scripts.process.melt(<rats:block_of_cheese>, <liquid:cheese> * 1000);
scripts.process.melt(<ore:foodCheese>, <liquid:cheese> * 250);
mods.tconstruct.Casting.addBasinRecipe(<rats:block_of_cheese>, null, <liquid:cheese>, 1000);

// Titanium-Iridium Alloy (equal parts)
mods.tconstruct.Alloy.addRecipe(<liquid:titanium_iridium_alloy> * 288, [<liquid:titanium> * 144, <liquid:iridium> * 144]);
scripts.process.melt(<advancedrocketry:productnugget:1>, <liquid:titanium_iridium_alloy> * 16);
scripts.process.melt(<advancedrocketry:productingot:1>, <liquid:titanium_iridium_alloy> * 144);
scripts.process.melt(<advancedrocketry:metal0:1>, <liquid:titanium_iridium_alloy> * 1296);
mods.tconstruct.Casting.addTableRecipe(<advancedrocketry:productnugget:1>, <tconstruct:cast_custom:1>, <liquid:titanium_iridium_alloy>, 16);
mods.tconstruct.Casting.addTableRecipe(<advancedrocketry:productingot:1>, <tconstruct:cast_custom>, <liquid:titanium_iridium_alloy>, 144);
mods.tconstruct.Casting.addBasinRecipe(<advancedrocketry:metal0:1>, null, <liquid:titanium_iridium_alloy>, 1296);

// Molten Quantum
mods.tconstruct.Alloy.addRecipe(<liquid:quantum> * 432, [<liquid:energetic_metal> * 144, <liquid:fluxed_electrum> * 144, <liquid:titanium_iridium_alloy> * 144]);
scripts.process.melt(<requious:quantron:*>, <liquid:quantum> * 144);
mods.tconstruct.Casting.addTableRecipe(<requious:quantron>, <tconstruct:cast_custom:2>, <liquid:quantum>, 144);

// Sunshine from Sun conglomerate
mods.mechanics.addTubeRecipe([<contenttweaker:conglomerate_of_sun>], <liquid:liquid_sunshine> * 1000);

// Life Essence from Sun conglomerate
mods.mechanics.addTubeRecipe([<contenttweaker:conglomerate_of_life>], <liquid:lifeessence> * 1000);

// Silicon Block
<ore:blockSilicon>.add(<contenttweaker:silicon_block>);
craft.shapeless(<contenttweaker:silicon_block>, 'AAAAAAAAA', { A: <ore:ingotSilicon> });
craft.shapeless(<libvulpes:productingot:3> * 9, 'A', { A: <ore:blockSilicon> });

// [Conglomerate Of Life] from [Heart Dust][+3]
craft.remake(<contenttweaker:conglomerate_of_life>, ['pretty',
  'w D w',
  'C ▲ C',
  'w D w'], {
  'w': <ore:woolRed>, // Red Wool
  'D': <iceandfire:dragon_meal>, // Dragon Meal
  'C': <ore:foodCheese>, // Cheese
  '▲': <scalinghealth:heartdust>, // Heart Dust
});

// [Conglomerate_Of_Sun*8] from [Totem_of_Undying][+3]
craft.make(<contenttweaker:conglomerate_of_sun> * 12, ['pretty',
  'R o R',
  'C T C',
  'R o R'], {
  R: <ore:myrmexResin>, // Desert Myrmex Resin Chunk
  C: <exnihilocreatio:hive:1>,
  T: <minecraft:totem_of_undying>, // Totem of Undying
  o: <ore:dropRoyalJelly>, // Royal Jelly
});

// Saturate Phosphor
scripts.process.fill(<contenttweaker:empowered_phosphor>, <fluid:syngas> * 100, <contenttweaker:saturated_phosphor>, 'only: MechanicalDryingBasin NCInfuser Transposer');
mods.inworldcrafting.FluidToItem.transform(<contenttweaker:saturated_phosphor> * 4, <fluid:syngas>, [<contenttweaker:empowered_phosphor> * 4], true);

// [Empowered Phosphor] from [Phosphor][+1]
scripts.process.alloy([<contenttweaker:blasted_coal>, <forestry:phosphor>], <contenttweaker:empowered_phosphor> * 2, 'Only: Kiln Induction');

// Conglomerate Of Coal
mods.inworldcrafting.ExplosionCrafting.explodeBlockRecipe(<contenttweaker:blasted_coal> * 4, <contenttweaker:conglomerate_of_coal>);
craft.make(<contenttweaker:conglomerate_of_coal>, ['pretty',
  'L B L',
  '▲ i ▲',
  'L B L'], {
  '▲': <mechanics:fuel_dust_tiny>, // Tiny Pile of Heavy Fuel Dust
  'B': <randomthings:ingredient:13>, // Blackout Powder
  'i': <forestry:bituminous_peat>, // Bituminous Peat
  'L': <rats:little_black_squash_balls>, // Little Black Squash Balls
});

// Special crafting case for Garbage Singularity
mods.extendedcrafting.CompressionCrafting.addRecipe(<contenttweaker:garbage_singularity>.withTag({ completed: 1 as byte }),
  <rats:garbage_pile>, 10000, <rats:idol_of_ratlantis>, 2000000, 100000);

// Molten Electronics casts
mods.tconstruct.Casting.addTableRecipe(<opencomputers:material:7>, <tconstruct:cast>.withTag({ PartType: 'tconstruct:shard' }), <liquid:electronics>, 8);
mods.tconstruct.Casting.addTableRecipe(<opencomputers:material:6>, <tconstruct:cast_custom:1>, <liquid:electronics>, 16);
mods.tconstruct.Casting.addTableRecipe(<opencomputers:storage>, null, <liquid:electronics>, 144);
mods.tconstruct.Casting.addTableRecipe(<opencomputers:material:8>, <tconstruct:cast_custom>, <liquid:electronics>, 144);
mods.tconstruct.Casting.addTableRecipe(<opencomputers:material:10>, <tconstruct:cast_custom:3>, <liquid:electronics>, 144);
mods.tconstruct.Casting.addTableRecipe(<opencomputers:material:9>, <tconstruct:cast>.withTag({ PartType: 'tconstruct:sign_head' }), <liquid:electronics>, 144 * 3);
mods.tconstruct.Casting.addTableRecipe(<opencomputers:material:5>, <tconstruct:cast_custom:4>, <liquid:electronics>, 144 * 4);
mods.tconstruct.Casting.addTableRecipe(<opencomputers:material:11>, <tconstruct:cast>.withTag({ PartType: 'tconstruct:hammer_head' }), <liquid:electronics>, 144 * 8);
mods.tconstruct.Casting.addBasinRecipe(<opencomputers:case1>, null, <liquid:electronics>, 144 * 9);

// Anglesite - Highest tier of Tech mods crystals
mods.extendedcrafting.CombinationCrafting.addRecipe(<contenttweaker:item_ore_anglesite>, 100000000, 1000000,
  <additionalcompression:gravelend_compressed:1>, [
    <ore:itemEntangled>,
    <biomesoplenty:terrestrial_artifact>,
    <ore:clathrateGlowstone>,
    <ore:clathrateRedstone>,
    <ore:clathrateEnder>,
    <ore:crystalSlagRich>,
    <ore:itemAttractorCrystal>,
    <ore:itemWeatherCrystal>,
    <ore:itemPrecientCrystal>,
    <ore:crystalLitherite>,
    <ore:crystalErodium>,
    <ore:crystalKyronite>,
    <ore:crystalPladium>,
    <ore:crystalIonite>,
    <ore:crystalAethium>,
    <ore:skullSentientEnder>,
    <enderio:item_basic_capacitor:2>,
    <ore:crystalPureFluix>,
    <ore:gemDilithium>,
    <ore:slimecrystalPink>,
  ]);

// Benitoite - Highest tier of non-Tech mods crystals
val benitoiteIngrs = [
  <ore:eternalLifeEssence>,
  <thaumcraft:mechanism_complex>,
  <ore:elvenDragonstone>,
  <ore:manaPearl>,
  <ore:ingotElvenElementium>,
  <botania:pylon:1>,
  <ore:manaDiamond>,
  <ore:elvenPixieDust>,
  <astralsorcery:itemcraftingcomponent:4>,
  <astralsorcery:itemcoloredlens:6>,
  <bloodmagic:blood_rune:9>,
  <bloodmagic:blood_rune:10>,
  <bloodmagic:points_upgrade>,
  <bloodmagic:slate:4>,
  <rats:gem_of_ratlantis>,
  <ore:carminite>,
  <randomthings:ingredient:2>,
  <extrautils2:ingredients:5>,
  <cyclicmagic:soulstone>,
  <astralsorcery:itemcelestialcrystal:*>,
] as IIngredient[];

mods.extendedcrafting.CombinationCrafting.addRecipe(
  <contenttweaker:item_ore_benitoite>, 100000000, 1000000,
  <additionalcompression:gravelnether_compressed:1>,
  benitoiteIngrs
);

mods.thaumcraft.Infusion.registerRecipe(
  'benitoite', // Name
  'INFUSION', // Research
  <contenttweaker:item_ore_benitoite>, // Output
  15, // Instability
  Aspects('1000🩸 1000🔷 1000🐲'),
  <additionalcompression:gravelnether_compressed:1>, // CentralItem
  benitoiteIngrs
);

// Dimlet
val bixbiteDimlet = <rftoolsdim:known_dimlet:2>.withTag({
  dkey: 'contenttweaker:ore_bixbite@0',
});

// Bixbite - Highest tier of Life/Blood themed crystals
val bixbiteIngrs = [
  <darkutils:monolith>,
  <draconicevolution:ender_energy_manipulator>,
  <biomesoplenty:sapling_1:7>,
  <contenttweaker:saturated_phosphor>,
  <iceandfire:gorgon_head>,
  <randomthings:ingredient:1>,
  <twilightforest:huge_stalk>,
  <iceandfire:siren_tear>,
  <nuclearcraft:wasteland_earth>,
  <ore:dragonsteelIngot>,
  <tconevo:material:2>,
  <ore:blockDimensional>,
  <ore:ingotFiery>,
  <twilightforest:castle_rune_brick>,
  <draconicevolution:infused_obsidian>,
  <extrautils2:decorativesolid:6>,
  <minecraft:dragon_breath>,
  <biomesoplenty:terrarium:*>,
  <ore:itemFiery>,
  <ore:sequoiaLog>,
] as IIngredient[];

mods.extendedcrafting.CombinationCrafting.addRecipe(
  bixbiteDimlet, 100000000, 1000000,
  <extrautils2:compressedgravel:1>,
  bixbiteIngrs
);

mods.thaumcraft.Infusion.registerRecipe(
  'bixbite', // Name
  'INFUSION', // Research
  bixbiteDimlet, // Output
  15, // Instability
  Aspects('1000🩸 1000☀️ 1000💀'),
  <extrautils2:compressedgravel:1>, // CentralItem
  bixbiteIngrs
);

// ------------------------------------------------------------------
// Benefication & cleanup for custom gem ores
// Each new ore registered in scripts/cot/init.zs needs:
//   1. A beneficiate() call below (adds ore-processing recipes via JAOPCA).
//   2. A cleanupExnihilo() call to remove the extra ingot/dust variants
//      that ExNihilo / JAOPCA auto-generate.
//   3. A Blood-Magic AlchemyTable recipe removal to stop cutting-fluid
//      duplication of the raw ore block.
// Corresponding oredict entries are in scripts/category/oredict.zs.
// ------------------------------------------------------------------
scripts.process.beneficiate(<contenttweaker:ore_anglesite>, 'Anglesite', 1);
scripts.process.beneficiate(<contenttweaker:ore_benitoite>, 'Benitoite', 1);
scripts.process.beneficiate(<contenttweaker:ore_bixbite>, 'Bixbite', 1);

// Remove excess items added by ExNihilo
function cleanupExnihilo(base as IItemStack) as void {
  // Remove Ingot
  val ingot = base.definition.makeStack(3);
  mods.immersiveengineering.ArcFurnace.removeRecipe(ingot);

  // Remove Dust
  val dust = base.definition.makeStack(2);
  mods.immersiveengineering.Crusher.removeRecipe(dust);
}

cleanupExnihilo(<contenttweaker:item_ore_anglesite>);
cleanupExnihilo(<contenttweaker:item_ore_benitoite>);
cleanupExnihilo(<contenttweaker:item_ore_bixbite>);

mods.bloodmagic.AlchemyTable.removeRecipe([<contenttweaker:ore_anglesite>, <bloodmagic:cutting_fluid>]);
mods.bloodmagic.AlchemyTable.removeRecipe([<contenttweaker:ore_benitoite>, <bloodmagic:cutting_fluid>]);
mods.bloodmagic.AlchemyTable.removeRecipe([<contenttweaker:ore_bixbite>, <bloodmagic:cutting_fluid>]);

// Perfect Fuel is best fluid fuel in game
mods.tconstruct.Alloy.addRecipe(<liquid:perfect_fuel>, [
  <liquid:rocketfuel> * 40,
  <liquid:enrichedlava> * 40,
  <liquid:sunnarium> * 10,
]);

// Usage for Perfect Fuel
mods.enderio.CombustionGen.addFuel(<fluid:perfect_fuel>, 20000, 1500000);
mods.thermalexpansion.MagmaticDynamo.addFuel(<fluid:perfect_fuel>, 2000000000);

// -------------------------------------------------------------------

/*
# Knowledge absorber craft
# [Golden eye] from [Ender Orb Translocator][+3]
craft.make(<contenttweaker:knowledge_absorber>, ["pretty",
  "  *  ",
  "L E L",
  "  R  "], {
  "*": <extrautils2:suncrystal>,  # Sun Crystal
  "L": <ore:shardLormyte>,        # Lormyte Crystal
  "E": <cyclicmagic:ender_pearl_mounted>.anyDamage(), # Ender Orb Translocator
  "R": <ore:itemResin>, # Sticky Resin
});

# Oh my gold, this hack!
# I cant use random() function, because it would return different values
# on client and server, that would result ingredient being
# dissapearing on one side and persist on another.
# This code not perfect any way - it would give different values
# when playing on server. But it would be happen stable amount of times.
static absorber_crafts_count as long[crafttweaker.world.IWorld] = {} as long[crafttweaker.world.IWorld];

val transformedAbsorber = <contenttweaker:knowledge_absorber>.anyDamage().transform(function(item, player) {
  absorber_crafts_count[player.world] =
    (absorber_crafts_count[player.world]?.asLong() ?? 0) + 1;

  val damaged = (item.damage) < item.maxDamage
    ? item.withDamage(item.damage + 1)
    : null;

  if(!item.isEnchanted || item.enchantments.length < 1) return damaged;

  for ench in item.enchantments {
    if(ench.definition != <enchantment:minecraft:unbreaking>) continue;
    return (
      (player.world.worldInfo.worldTotalTime + absorber_crafts_count[player.world] as long) % ((ench.level + 1) as long) != 0
    ) ? item : damaged;
  }
  return damaged;
});

# Create "Void Miner" recipes by animals
for mobName, arr in {
  Cow     : [<ore:endstone>, <netherendingores:ore_end_modded_1:11>],
  Pig     : [<ore:endstone>, <netherendingores:ore_end_vanilla:3>],
  Cat     : [<ore:endstone>, <endreborn:block_wolframium_ore>],
  Enderman: [<ore:endstone>, <endreborn:dragon_essence>],
  Chicken : [<ore:endstone>, <netherendingores:ore_end_vanilla:6>],
  Dog     : [<ore:stone>,    <actuallyadditions:block_misc:3>],
  Sheep   : [<ore:stone>,    <forestry:resources>],
  Creeper : [<ore:endstone>, <netherendingores:ore_end_vanilla:1>],
  Zombie  : [<ore:endstone>, <netherendingores:ore_end_modded_1:12>],
} as IIngredient[][string] {
  val book = scripts.mods.bibliocraft_books.bookWrittenBy_ingr[mobName];
  if(arr.length < 2 || isNull(arr[0]) || isNull(arr[1]) || isNull(book)) continue;
  val input = arr[0];
  val output = arr[1].itemArray[0];
  recipes.addShapeless("knowledge_absorber_"~mobName, output * 7, [
    input, book, input,
    input, transformedAbsorber, input,
    input, input, input,
  ]);
}
*/
