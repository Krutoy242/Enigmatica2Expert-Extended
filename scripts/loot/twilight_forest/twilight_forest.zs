#modloaded loottweaker twilightforest tconstruct conarm
#ignoreBracketErrors

// Add Little Blueprints to Aurora caches
scripts.lib.loot.addLootToPool('twilightforest:structures/aurora_cache/common', 'main', {
  <littletiles:recipeadvanced>: [1, 0, 2, 6],
});
scripts.lib.loot.addLootToPool('twilightforest:structures/aurora_room/common', 'main', {
  <littletiles:recipeadvanced>: [1, 0, 2, 6],
});

scripts.lib.loot.addLootToPool('twilightforest:structures/tree_cache/uncommon', 'main', {
  <randomthings:spectresapling>: [1, 0, 1, 2],
});

scripts.lib.loot.tweak('twilightforest:entities/helmet_crab', 'fish', 'minecraft:fish', null, [<harvestcraft:crabrawitem>], [1, 3], false, 1, true);

val steeleafArmorEntries as string[] = [
  'twilightforest:steeleaf_helmet',
  'twilightforest:steeleaf_chestplate',
  'twilightforest:steeleaf_leggings',
  'twilightforest:steeleaf_boots',
];

for table in [
  'twilightforest:structures/darktower_key/uncommon',
  'twilightforest:structures/labyrinth_room/uncommon',
  'twilightforest:structures/stronghold_room/uncommon',
] as string[] {
  scripts.lib.loot.replaceArmorWithConArm(table, 'main', steeleafArmorEntries, 'steeleaf');
  scripts.lib.loot.replaceWithMaterialParts(table, 'main', ['twilightforest:steeleaf_pickaxe'], { <tconstruct:pick_head>: 1 }, 'steeleaf');
}

scripts.lib.loot.replaceArmorWithConArm('twilightforest:structures/labyrinth_vault/uncommon', 'main', steeleafArmorEntries, 'steeleaf');
scripts.lib.loot.replaceWithMaterialParts('twilightforest:structures/labyrinth_vault/rare', 'main', ['twilightforest:steeleaf_pickaxe'], { <tconstruct:pick_head>: 1 }, 'steeleaf');

// Remove empty vanilla-only armor/tool pools stripped by purge_loot
scripts.lib.loot.removePools('twilightforest:entities/boggard', ['boots', 'pick']);
scripts.lib.loot.removePools('twilightforest:entities/lich', ['bling']);
scripts.lib.loot.tweak('twilightforest:entities/deer', 'meat', 'twilightforest:raw_venison', null, [<harvestcraft:venisonrawitem>], [1, 3], false, 1, true);

scripts.lib.loot.addDrop('twilightforest:entities/ice_crystal', 'e2ee_dragon_ice', <iceandfire:dragon_ice>, [1, 3]);
scripts.lib.loot.addDrop('twilightforest:entities/pinch_beetle', 'e2ee_blitz_powder', <thermalfoundation:material:2051>, [1, 3]);
scripts.lib.loot.addDrop('twilightforest:entities/redcap', 'e2ee_tconevo_material', <tconevo:material> % 50, [1, 2], true);
scripts.lib.loot.addDrop('twilightforest:entities/slime_beetle', 'e2ee_slime_crystal', <tconstruct:materials:9>, [1, 3]);
scripts.lib.loot.addDrop('twilightforest:entities/wraith', 'e2ee_holier_fog', <enderio:block_holier_fog>, [10, 40]);
scripts.lib.loot.addDrop('twilightforest:entities/tower_broodling', 'e2ee_osgloglasnugget', <plustic:osgloglasnugget> % 50, [1, 3], true);
scripts.lib.loot.addDrop('twilightforest:entities/tower_golem', 'e2ee_enrichedalloy', <mekanism:enrichedalloy> % 50, [1, 2], true);
scripts.lib.loot.addDrop('twilightforest:entities/harbinger_cube', 'e2ee_printed_silicon', <appliedenergistics2:material:20>, [1, 3]);
scripts.lib.loot.addChoicePool('twilightforest:entities/squirrel', 'e2ee_nuts', [
  <harvestcraft:chestnutitem>,
  <harvestcraft:hazelnutitem>,
  <harvestcraft:nutmegitem>,
  <harvestcraft:peanutitem>,
  <harvestcraft:waterchestnutitem>,
], [1, 1], 0.3f, false, true);
