#modloaded voidislandcontrol gamestages zenutils roidtweaker
#priority -200
#reloadable

import crafttweaker.player.IPlayer;
import crafttweaker.text.ITextComponent.fromTranslation;
import native.com.bartz24.voidislandcontrol.api.event.IslandCreateEvent;

function makeSkyblocker(player as IPlayer) as void {
  if (player.hasGameStage('skyblock')) return;
  scripts.skyblock.addGameStage.grant(player);
  player.sendRichTextMessage(fromTranslation('e2ee.skyblock.now_skyblocker'));
}

// `/island create` reports its failures with a chat message instead of an error, and Forge's
// CommandEvent fires before the command even runs. The only reliable proof that a player really
// became a Skyblocker is VoidIslandControl handing them an island.
events.register(function (e as IslandCreateEvent) {
  if (isNull(e.getIslandPosition())) return;
  val player = server.getPlayerByUUID(toString(e.getPlayerUUID()));
  if (isNull(player)) return;
  makeSkyblocker(player);
});
