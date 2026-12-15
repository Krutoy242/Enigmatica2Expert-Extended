#modloaded loottweaker immersiveengineering tconstruct
#ignoreBracketErrors

scripts.lib.loot.replaceWithMaterialParts(
  'immersiveengineering:chests/engineers_house',
  'immersiveengineering:engineers_village_house_2',
  [
    'immersiveengineering:pickaxe_steel',
    'immersiveengineering:shovel_steel',
    'immersiveengineering:axe_steel',
    'immersiveengineering:sword_steel',
  ],
  {
    <tconstruct:pick_head>   : 5,
    <tconstruct:shovel_head> : 5,
    <tconstruct:axe_head>    : 5,
    <tconstruct:sword_blade> : 3,
  },
  'steel'
);
