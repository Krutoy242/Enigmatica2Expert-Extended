#modloaded zenutils
#reloadable

import mods.zenutils.EventPriority;
import native.net.minecraft.inventory.EntityEquipmentSlot;
import native.net.minecraft.item.ItemStack;
import native.net.minecraftforge.event.entity.player.PlayerSetSpawnEvent;

function isItemId(stack as ItemStack, targetId as string) as bool {
  if (isNull(stack) || stack.isEmpty()) return false;
  val regName = stack.item.registryName;
  return !isNull(regName) && regName.toString() == targetId;
}

// Cancel non-forced respawn updates triggered by sleeping bags or non-bed blocks
// so LetMeSleep's Always Set Spawn can move bed spawns without sleeping bags wiping them.
// Per-mod #modloaded guards are omitted intentionally because all checks use string IDs.
events.register(function (event as PlayerSetSpawnEvent) {
  val player = event.entityPlayer;
  val world = player.world;
  if (world.isRemote) return;

  val newSpawn = event.newSpawn;
  if (event.isForced() || isNull(newSpawn)) return;

  // OpenBlocks sleeps at player.position while wearing the bag in CHEST; note that standing
  // directly on top of a bed block while wearing the bag as chest armor will also suppress spawn.
  if (newSpawn.equals(player.position)
    && isItemId(player.getItemStackFromSlot(EntityEquipmentSlot.CHEST), 'openblocks:sleeping_bag')) {
    event.setCanceled(true);
    return;
  }

  val state = world.getBlockState(newSpawn);
  val block = state.block;
  val blockId = block.registryName;
  if (!block.isBed(state, world, newSpawn, player)
    || (!isNull(blockId) && blockId.toString().startsWith('travelersbackpack:sleeping_bag'))) {
    event.setCanceled(true);
  }
}, EventPriority.high());
