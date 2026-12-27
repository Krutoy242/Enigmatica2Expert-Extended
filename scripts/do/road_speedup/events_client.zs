#sideonly client
#reloadable
#priority -100
#modloaded zenutils

import crafttweaker.event.PlayerTickEvent;
import crafttweaker.util.Math.floor;
import crafttweaker.world.IBlockPos;
import scripts.do.road_speedup.init.op;

events.register(function (e as PlayerTickEvent) {
  // Only run on the client at the start of a tick
  if (e.phase != 'START' || e.side != 'CLIENT') return;

  val player = e.player;
  if (isNull(player?.world) || !player.onGround) return;
  if ((player.moveForward == 0 && player.moveStrafing == 0) || player.isInWater) return;

  // Get the block state directly under the player's feet
  val blockState = player.world.getBlockState(IBlockPos.create(floor(player.x), player.y - 0.06, floor(player.z)));
  if (isNull(blockState?.block?.definition)) return;

  val blockDef = blockState.block.definition;

  val checkFnIndex = op.speedupDefinitions[blockDef];
  if (isNull(checkFnIndex)) return;

  val checkFn = op.speedupConditions[checkFnIndex as int];
  val speedMultiplier = checkFn(blockState);
  if (speedMultiplier <= 0) return;

  // Apply speed boost
  player.motionX *= speedMultiplier;
  player.motionZ *= speedMultiplier;
});
