#modloaded loottweaker
#ignoreBracketErrors
#priority 10

import crafttweaker.data.IData;
import crafttweaker.item.IItemStack;
import crafttweaker.item.WeightedItemStack;
import crafttweaker.util.IRandom;
import crafttweaker.util.Math;
import loottweaker.LootTweaker;
import mods.daomephsta_loot_shared.LootContext;
import mods.daomephsta_loot_shared.LootFunction;
import loottweaker.vanilla.loot.Conditions;
import loottweaker.vanilla.loot.Functions;
import mods.zentoolforge.Toolforge;
import mods.zenutils.DataUpdateOperation.APPEND;
import mods.zenutils.DataUpdateOperation.REMOVE;
import modtweaker.tconstruct.ITICMaterial;

// Never target 'main' for new drops: tables lacking a native 'main' pool get an empty synthetic one from AA (DungeonLoot#onLootTableLoad, 5-10 rolls) or Cyclic (LootTableModule#onLootTableLoad, 1-2 + 1 bonus rolls); use addDrop()/addChoicePool() with a dedicated pool.

// Remove old drop and add new
function tweak(
  table as string,
  poolStr as string,
  entryToRemove as string,
  itemToRemove as IItemStack,
  itemsToAdd as WeightedItemStack[],
  minMax as int[],
  isByPlayer as bool = false,
  poolWeight as int = 1,
  furnaceSmelt as bool = false
) {
  if (isNull(entryToRemove)) {
    logger.logWarning('loot.zs: tweak() without entryToRemove on ' ~ table ~ ' (' ~ poolStr ~ '); use addDrop()/addChoicePool() for additive drops');
  }
  // Current pool
  val pool = LootTweaker.getTable(table).getPool(poolStr);
  // Remove old drops if specified
  if (!isNull(entryToRemove))
    pool.removeEntry(entryToRemove);

  // Add new drops
  if (!isNull(itemsToAdd)) {
    for itemToAdd in itemsToAdd {
      var conditions = isByPlayer ? [Conditions.killedByPlayer()] : [];

      if (itemToAdd.chance < 1.0f) {
        conditions += Conditions.randomChance(itemToAdd.chance);
      }

      var functions = [
        Functions.setCount(minMax[0], minMax[1]),
        Functions.lootingEnchantBonus(0, 1, 0),
      ] as LootFunction[];

      if (furnaceSmelt) {
        functions += {
          'function': 'minecraft:furnace_smelt',
          conditions    : [
            {
              properties: { 'minecraft:on_fire': true },
              entity    : 'this',
              condition : 'minecraft:entity_properties',
            },
          ],
        } as LootFunction;
      }

      pool.addItemEntry(itemToAdd.stack, poolWeight, 0, functions, conditions);
    }
  }

  // Remove old item from JEI and crafts
  // usually need when unify meat
  if (!isNull(itemToRemove)) {
    Purge(utils.smelt(itemToRemove)).furn();
    Purge(itemToRemove);
  }
}

// Add an independent drop in a dedicated 1-roll pool.
function addDrop(
  tableName as string,
  poolName as string,
  itemToAdd as WeightedItemStack,
  minMax as int[],
  isByPlayer as bool = false,
  applyLooting as bool = true,
  furnaceSmelt as bool = false
) as void {
  if (isNull(itemToAdd) || isNull(itemToAdd.stack)) return;
  if (isNull(minMax) || minMax.length < 2 || minMax[0] < 0 || minMax[1] < minMax[0]) {
    logger.logWarning('loot.zs: invalid minMax in addDrop() on ' ~ tableName ~ ' (' ~ poolName ~ '); skipping');
    return;
  }
  if (itemToAdd.chance <= 0.0f) {
    logger.logWarning('loot.zs: non-positive chance in addDrop() on ' ~ tableName ~ ' (' ~ poolName ~ '); skipping');
    return;
  }
  val pool = LootTweaker.getTable(tableName).addPool(poolName, 1.0f, 1.0f, 0.0f, 0.0f);

  var conditions = isByPlayer ? [Conditions.killedByPlayer()] : [];
  if (itemToAdd.chance < 1.0f) {
    conditions += Conditions.randomChance(itemToAdd.chance);
  }
  if (conditions.length > 0) {
    pool.addConditions(conditions);
  }

  var functions = [Functions.setCount(minMax[0], minMax[1])] as LootFunction[];
  if (applyLooting) {
    functions += Functions.lootingEnchantBonus(0, 1, 0);
  }
  if (furnaceSmelt) {
    functions += {
      'function': 'minecraft:furnace_smelt',
      conditions: [
        {
          properties: { 'minecraft:on_fire': true },
          entity    : 'this',
          condition : 'minecraft:entity_properties',
        },
      ],
    } as LootFunction;
  }

  pool.addItemEntry(itemToAdd.stack, 1, 0, functions, [], poolName);
}

// Add a mutually exclusive 1-of-N drop in a dedicated 1-roll pool.
// poolChance is applied to the whole pool; all entries have equal weight.
function addChoicePool(
  tableName as string,
  poolName as string,
  itemsToAdd as IItemStack[],
  minMax as int[],
  poolChance as float = 1.0f,
  isByPlayer as bool = false,
  applyLooting as bool = false
) as void {
  if (isNull(itemsToAdd) || itemsToAdd.length == 0) return;
  if (isNull(minMax) || minMax.length < 2 || minMax[0] < 0 || minMax[1] < minMax[0]) {
    logger.logWarning('loot.zs: invalid minMax in addChoicePool() on ' ~ tableName ~ ' (' ~ poolName ~ '); skipping');
    return;
  }
  if (poolChance <= 0.0f) {
    logger.logWarning('loot.zs: non-positive poolChance in addChoicePool() on ' ~ tableName ~ ' (' ~ poolName ~ '); skipping');
    return;
  }
  var validCount = 0;
  for stack in itemsToAdd {
    if (!isNull(stack)) validCount += 1;
  }
  if (validCount == 0) return;
  val pool = LootTweaker.getTable(tableName).addPool(poolName, 1.0f, 1.0f, 0.0f, 0.0f);

  var conditions = isByPlayer ? [Conditions.killedByPlayer()] : [];
  if (poolChance < 1.0f) {
    conditions += Conditions.randomChance(poolChance);
  }
  if (conditions.length > 0) {
    pool.addConditions(conditions);
  }

  var functions = [Functions.setCount(minMax[0], minMax[1])] as LootFunction[];
  if (applyLooting) {
    functions += Functions.lootingEnchantBonus(0, 1, 0);
  }

  for i, stack in itemsToAdd {
    if (isNull(stack)) continue;
    pool.addItemEntry(stack, 1, 0, functions, [], poolName ~ '_' ~ i);
  }
}

function removePools(tableName as string, stringList as string[]) as void {
  val table = LootTweaker.getTable(tableName);
  for str in stringList {
    table.removePool(str);
  }
}

function removeEtriesFromPool(tableName as string, poolName as string, stringList as string[]) as void {
  val pool = LootTweaker.getTable(tableName).getPool(poolName);
  for str in stringList {
    pool.removeEntry(str);
  }
}

function clearPool(tableName as string, poolName as string) as void {
  LootTweaker.getTable(tableName).getPool(poolName).clearEntries();
}

function addLootToPool(tableName as string, poolName as string, lootTable as int[][IItemStack]) as void {
  val pool = LootTweaker.getTable(tableName).getPool(poolName);
  for key, value in lootTable {
    if (isNull(key)) continue;
    val weight = value[0];
    val luckQuality = value[1];
    pool.addItemEntry(
      key, weight, luckQuality,
      [Functions.setCount(value[2], value[3])],
      []
    );
  }
}

function replaceWithMaterialParts(
  tableName as string,
  poolName as string,
  removeEntries as string[],
  partsWeights as int[IItemStack],
  material as string,
  luckQuality as int = 0,
  minCount as int = 1,
  maxCount as int = 1
) as void {
  if (isNull(material) || material.length == 0) {
    logger.logWarning('loot.zs: empty material while replacing entries in ' ~ tableName ~ ' (' ~ poolName ~ '); skipping');
    return;
  }
  if (isNull(partsWeights)) {
    logger.logWarning('loot.zs: null partsWeights while replacing entries in ' ~ tableName ~ ' (' ~ poolName ~ ') for material ' ~ material ~ '; skipping');
    return;
  }
  if (minCount <= 0 || maxCount < minCount) {
    logger.logWarning('loot.zs: invalid count range [' ~ minCount ~ ', ' ~ maxCount ~ '] in ' ~ tableName ~ ' (' ~ poolName ~ '); skipping');
    return;
  }
  var validCount = 0;
  for base, weight in partsWeights {
    if (isNull(base)) {
      logger.logWarning('loot.zs: null part item while replacing entries in ' ~ tableName ~ ' (' ~ poolName ~ ') for material ' ~ material);
      continue;
    }
    if (weight <= 0) continue;
    validCount += 1;
  }
  if (validCount == 0) {
    logger.logWarning('loot.zs: no valid replacement parts for ' ~ tableName ~ ' (' ~ poolName ~ ') material ' ~ material ~ '; skipping removal');
    return;
  }
  val pool = LootTweaker.getTable(tableName).getPool(poolName);
  if (!isNull(removeEntries)) {
    for entry in removeEntries {
      if (isNull(entry) || entry.length == 0) continue;
      pool.removeEntry(entry);
    }
  }
  for base, weight in partsWeights {
    if (isNull(base) || weight <= 0) continue;
    val part = base.updateTag({ Material: material });
    val metaSuffix = part.damage != 0 ? ('_' ~ part.damage) : '';
    val entryName = part.definition.id ~ metaSuffix ~ '_' ~ material;
    pool.addItemEntry(
      part,
      weight,
      luckQuality,
      [Functions.setCount(minCount, maxCount)],
      [],
      entryName
    );
  }
}

function replaceArmorWithConArm(
  tableName as string,
  poolName as string,
  removeEntries as string[],
  material as string,
  coreWeight as int = 1,
  plateWeight as int = 1,
  trimWeight as int = 1,
  luckQuality as int = 0
) as void {
  val armorParts as int[IItemStack] = {
    <conarm:helmet_core>   : coreWeight,
    <conarm:chest_core>    : coreWeight,
    <conarm:leggings_core> : coreWeight,
    <conarm:boots_core>    : coreWeight,
    <conarm:armor_plate>   : plateWeight,
    <conarm:armor_trim>    : trimWeight,
  };
  replaceWithMaterialParts(tableName, poolName, removeEntries, armorParts, material, luckQuality);
}

function addSpecialTool(tableName as string, tool as IItemStack, materials as string[], displayName as string) as void {
  val pool = LootTweaker.getTable(tableName).addPool('specialTool', 1.0f, 1.0f, 0.0f, 0.0f);
  pool.addConditions([Conditions.randomChance(0.05)]);
  pool.addItemEntry(tool, 1, 0,
    [Functions.zenscript(function (input as IItemStack, rng as IRandom, context as LootContext) as IItemStack {
      var materialList = [] as ITICMaterial[];
      for material in materials { materialList += Toolforge.getMaterialFromID(material); }
      return scripts.equipment.utils_tcon.addSingleModifier(Toolforge.buildTool(tool.definition, materialList).withDisplayName(displayName), 'tconevo.artifact');
    })], []);
}

function addRandomCapacitor(tableName as string, chance as float) as void {
  val pool = LootTweaker.getTable(tableName).addPool('enderIOCapacitor', 1.0f, 1.0f, 0.0f, 0.0f);
  pool.addItemEntry(<enderio:item_basic_capacitor:4>, 1, 0, [{ 'function': 'enderio:set_capacitor' }], []);
  pool.addConditions([Conditions.randomChance(chance)]);
}

function addAncientTomes(tableName as string, poolName as string, weight as int) as void {
  LootTweaker.getTable(tableName).getPool(poolName).addItemEntry(<quark:ancient_tome>, weight, 0, [{ 'function': 'quark:enchant_tome' }], []);
}

/*
██████╗  █████╗  ██████╗██╗  ██╗██████╗  █████╗  ██████╗██╗  ██╗    ██╗  ██╗ █████╗ ███╗   ██╗██╗     ██████╗ ███████╗██████╗
██╔══██╗██╔══██╗██╔════╝██║ ██╔╝██╔══██╗██╔══██╗██╔════╝██║ ██╔╝    ██║  ██║██╔══██╗████╗  ██║██║     ██╔══██╗██╔════╝██╔══██╗
██████╔╝███████║██║     █████╔╝ ██████╔╝███████║██║     █████╔╝     ███████║███████║██╔██╗ ██║██║     ██║  ██║█████╗  ██████╔╝
██╔══██╗██╔══██║██║     ██╔═██╗ ██╔═══╝ ██╔══██║██║     ██╔═██╗     ██╔══██║██╔══██║██║╚██╗██║██║     ██║  ██║██╔══╝  ██╔══██╗
██████╔╝██║  ██║╚██████╗██║  ██╗██║     ██║  ██║╚██████╗██║  ██╗    ██║  ██║██║  ██║██║ ╚████║███████╗██████╔╝███████╗██║  ██║
╚═════╝ ╚═╝  ╚═╝ ╚═════╝╚═╝  ╚═╝╚═╝     ╚═╝  ╚═╝ ╚═════╝╚═╝  ╚═╝    ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═══╝╚══════╝╚═════╝ ╚══════╝╚═╝  ╚═╝
*/

function addBackpackPool(tableName as string) as void {
  LootTweaker.getTable(tableName).addPool('lootBackpack', 1.0f, 1.0f, 0.0f, 0.0f);
}

function addBackpackEmpty(tableName as string, weight as int = 1) as void {
  LootTweaker.getTable(tableName).getPool('lootBackpack').addEmptyEntry(weight, 0, [], 'empty');
}

function addBackpackWithLoot(tableName as string, lootCommon as IData[], lootUncommon as IData[], lootRare as IData[], weight as int = 1) as void {
  LootTweaker.getTable(tableName).getPool('lootBackpack').addItemEntry(
    <travelersbackpack:travelers_backpack>,
    weight, 0,
    [Functions.zenscript(function (input as IItemStack, rng as IRandom, context as LootContext) as IItemStack {
      var dataTag = [] as IData;
      var slots = [] as IData;
      for i in 0 .. 48 {
        slots += [i];
      }

      for i in 0 .. rng.nextInt(48) {
        var table as IData[] = [];
        val number = rng.nextInt(100);
        if (number > 97) { table = lootRare; }
        else if (number > 80) { table = lootUncommon; }
        else { table = lootCommon; }
        val x = slots[rng.nextInt(slots.length)];
        slots = slots.deepUpdate([x], REMOVE);
        val item = table[rng.nextInt(table.length)];
        if (isNull(item)) continue;
        var dataToAdd as IData = { Slot: x, Count: rng.nextInt(item.tab[0], item.tab[1]), id: item.item.id };
        if (!isNull(item.item.tag)) dataToAdd = dataToAdd + { tag: item.item.tag };
        if (!isNull(item.item.Damage)) dataToAdd = dataToAdd + { Damage: item.item.Damage };

        dataTag = dataTag.deepUpdate([dataToAdd], APPEND);
      }
      return input.withTag({ Items: dataTag });
    })],
    [],
    'lootBackpack'
  );
}

function addBackpackForestryWithLoot(bagType as IItemStack, tableName as string, lootCommon as IData[], lootUncommon as IData[], lootRare as IData[], weight as int = 1) as void {
  LootTweaker.getTable(tableName).getPool('lootBackpack').addItemEntry(
    bagType,
    weight, 0,
    [Functions.zenscript(function (input as IItemStack, rng as IRandom, context as LootContext) as IItemStack {
      var dataTag = [] as IData;
      var slots = [] as IData;
      if (bagType.definition.id.endsWith('t2')) {
        slots = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18',
          'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
        ] as IData;
      }
      else {
        slots = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e'] as IData;
      }

      for i in 0 .. rng.nextInt(slots.length) {
        var table as IData[] = [];
        val number = 4.0 - Math.log(rng.nextInt(1, 65)) / Math.log(4);
        if (number > 3) { table = lootRare; }
        else if (number > 2) { table = lootUncommon; }
        else { table = lootCommon; }
        val x = slots[rng.nextInt(slots.length)];
        slots = slots.deepUpdate([x], REMOVE);
        val item = table[rng.nextInt(table.length)];
        if (isNull(item)) continue;
        var dataToAdd as IData = { Count: rng.nextInt(item.tab[0], item.tab[1]), id: item.item.id };
        if (!isNull(item.item.tag)) dataToAdd = dataToAdd + { tag: item.item.tag };
        if (!isNull(item.item.Damage)) dataToAdd = dataToAdd + { Damage: item.item.Damage };
        dataTag = dataTag.deepUpdate({ [x]: dataToAdd }, APPEND);
      }
      return input.withTag({ Slots: dataTag });
    })],
    [],
    `lootBackpackForestry${bagType.definition.id}`
  );
}

function addBackpackCyclicWithLoot(tableName as string, lootCommon as IData[], lootUncommon as IData[], lootRare as IData[], weight as int = 1) as void {
  LootTweaker.getTable(tableName).getPool('lootBackpack').addItemEntry(
    <cyclicmagic:storage_bag>,
    weight, 0,
    [Functions.zenscript(function (input as IItemStack, rng as IRandom, context as LootContext) as IItemStack {
      var dataTag = [] as IData;
      var slots = [] as IData;
      for i in 0 .. 76 {
        slots += [i];
      }

      for i in 0 .. rng.nextInt(76) {
        var table as IData[] = [];
        val number = 4.0 - Math.log(rng.nextInt(1, 65)) / Math.log(4);
        if (number > 3) { table = lootRare; }
        else if (number > 2) { table = lootUncommon; }
        else { table = lootCommon; }
        val x = slots[rng.nextInt(slots.length)];
        slots = slots.deepUpdate([x], REMOVE);
        val item = table[rng.nextInt(table.length)];
        if (isNull(item)) continue;
        var dataToAdd as IData = { Slot: x, Count: rng.nextInt(item.tab[0], item.tab[1]), id: item.item.id };
        if (!isNull(item.item.tag)) dataToAdd = dataToAdd + { tag: item.item.tag };
        if (!isNull(item.item.Damage)) dataToAdd = dataToAdd + { Damage: item.item.Damage };

        dataTag = dataTag.deepUpdate([dataToAdd], APPEND);
      }
      return input.withTag({ ItemInventory: dataTag });
    })],
    [],
    'lootBackpackCyclic'
  );
}
