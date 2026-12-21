/*

Allowing insert Dank/Null/ into dock only by using special catalyst item

*/

#reloadable
#modloaded danknull extendedcrafting
#priority -1

import crafttweaker.event.PlayerInteractBlockEvent;
import crafttweaker.item.IIngredient;
import crafttweaker.item.IItemStack;
import crafttweaker.player.IPlayer;

import scripts.lib.tellraw.itemObj;

// The start tier of DankNull which require to use catalyst item
static BASE_TIER as int = 1;

static catalystRequirments as IIngredient[] = [
  <extendedcrafting:material:14>,
  <extendedcrafting:material:15>,
  <extendedcrafting:material:16>,
  <extendedcrafting:material:17>,
  <extendedcrafting:material:18>,
  <extendedcrafting:material:19>,
] as IIngredient[];

for i in 0 .. 6 {
  val catalystIndex = i - BASE_TIER;
  val catalyst = catalystIndex < 0 ? null : catalystRequirments[catalystIndex];

  val baseIngredients = [
    <danknull:danknull_dock>,
    itemUtils.getItem('danknull:dank_null_' ~ i).marked('m'),
  ] as IIngredient[];

  recipes.addShapeless('danknull_catalyst_' ~ i,
    <danknull:danknull_dock>.withTag({
      BlockEntityTag: {
        id           : 'danknull:danknull_dock',
        DankNullStack: {
          id    : 'danknull:dank_null_' ~ i,
          Count : 1,
          Damage: 0 as short,
        },
      },
    }),
    isNull(catalyst) ? baseIngredients : baseIngredients + catalyst,
    function (out, ins, cInfo) {
      if (isNull(ins.m.tag)) return out;
      return out.withTag(out.tag.deepUpdate(
        { BlockEntityTag: { DankNullStack: { tag: ins.m.tag } } },
        mods.zenutils.DataUpdateOperation.MERGE
      )
      );
    },
    null);
}

// Consuming item mechanic
events.register(function (e as PlayerInteractBlockEvent) {
  val world = e.world;
  if (world.remote || e.canceled) return;

  // Not danknull
  if (isNull(e.block) || !(e.block.definition.id == 'danknull:danknull_dock')) return;

  // Determine if we taking Dank Null out or Putting it in
  val dockedId = e.block.data?.DankNullStack?.id?.asString();
  val hasDocked = !isNull(dockedId) && dockedId != 'minecraft:air';

  if (!hasDocked) return attemptToPutIn(e);
  if (e.player.isSneaking) return attemptToTakeOff(e, dockedId);
});

function attemptToPutIn(e as PlayerInteractBlockEvent) as void {
  // Creative players can do everything
  if (e.player.creative || e.player.isSneaking) return;

  val item = e.item;
  if (
    isNull(item)
    || isNull(item.definition)
    || !item.definition.id.matches('^danknull:dank_null_[0-6]$')
  ) {
    return;
  }

  val requiredItem = getRequiredItem(item);
  if (isNull(requiredItem)) return;

  val itemInInv = getItemInInventory(e.player, requiredItem);
  if (isNull(itemInInv)) {
    e.player.sendRichTextMessage(crafttweaker.text.ITextComponent.fromData([{
      translate: 'e2ee.danknull_dock.must_have',
      with     : [
        itemObj(requiredItem.items[0], 'white'),
        itemObj(item),
        itemObj(e.block.getItem(e.world, null, null), 'white'),
      ],
    }]));
    return e.cancel();
  }

  itemInInv.mutable().shrink(1);
}

function attemptToTakeOff(e as PlayerInteractBlockEvent, id as string) as void {
  if (
    e.player.creative
    || e.hand != 'MAIN_HAND'
    || !isNull(e.player.mainHandHeldItem)
    || !isNull(e.player.offHandHeldItem)
    || isNull(e.block.data)
  ) return;
  if (!id.matches('^danknull:dank_null_[0-6]$')) return;

  val dankInside = itemUtils.getItem(id, e.block.data.DankNullStack?.Damage ?? 0);
  if (isNull(dankInside)) return;

  val requiredItem = getRequiredItem(dankInside);
  if (isNull(requiredItem)) return;
  val itemEntity = requiredItem.items[0].createEntityItem(
    e.player.world, e.player.x as float, e.player.y as float, e.player.z as float);
  e.player.world.spawnEntity(itemEntity);
}

function getRequiredItem(dankNullItem as IItemStack) as IIngredient {
  val dankTier = dankNullItem.definition.id.substring('danknull:dank_null_'.length) as int;
  if (dankTier < BASE_TIER || dankTier > 5) return null;

  val catalystIndex = dankTier - BASE_TIER;
  return catalystRequirments[catalystIndex];
}

function getItemInInventory(player as IPlayer, ingr as IIngredient) as IItemStack {
  for i in 0 .. player.inventorySize {
    val item = player.getInventoryStack(i);
    if (isNull(item) || !ingr.matches(item)) continue;
    return item;
  }
  return null;
}
