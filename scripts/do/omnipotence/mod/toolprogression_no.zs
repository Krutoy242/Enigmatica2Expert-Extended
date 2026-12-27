#modloaded zenutils !toolprogression
#reloadable
#priority -100

import scripts.do.omnipotence.op.op;

events.register(function (e as native.net.minecraftforge.event.entity.player.PlayerEvent.HarvestCheck) {
  if (isNull(e.entityPlayer)) return;
  val player = e.entityPlayer.wrapper;
  if (isNull(player?.world)) return;
  if (!op.isPlayerOmnipotent(player)) return;
  e.setCanHarvest(true);
});
