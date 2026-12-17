#modloaded gamestages zenutils roidtweaker
#priority -100
#reloadable

import crafttweaker.data.IData;
import crafttweaker.player.IPlayer;
import crafttweaker.world.IWorld;

events.onPlayerLoggedIn(function (e as crafttweaker.event.PlayerLoggedInEvent) {
  if (e.player.world.remote) return;

  val data as IData = e.player.data.enigmatica;
  val logCount = 1 + (data?.logCount?.asInt() ?? 0);

  // First login ever
  if (logCount == 1) onFirstLogin(e);

  // Other logins
  e.player.update({ enigmatica: { logCount: logCount } });
  onEachLogin(e, logCount);
});

function onFirstLogin(e as crafttweaker.event.PlayerLoggedInEvent) as void {
  if (e.player.hasGameStage('skyblock') || e.player.hasGameStage('overworld')) return;

  if (e.player.world.dimension == 3) {
    grant(e.player);
  }
  else {
    if (e.player.world.dimensionType == 'planet') {
      scripts.do.omnipotence.op.op.grant(e.player);
      scripts.do.omnipotence.standard_template_construct.grant(e.player);
    }
    e.player.addGameStage('overworld');
  }
}

function onEachLogin(e as crafttweaker.event.PlayerLoggedInEvent, logCount as int) as void {
  if (logCount == 2 && e.player.hasGameStage('skyblock')) {
    showWithDelay(e.player, 'tooltips.dim_stages.remind_skyblock');
  }
}

function grant(player as IPlayer) as void {
  if (player.hasGameStage('skyblock')) return;
  player.addGameStage('skyblock');
  showWithDelay(player, 'tooltips.dim_stages.enter_skyblock');

  // Add Haste when player join Skyblock world for the first time
  player.addPotionEffect(<potion:minecraft:haste>.makePotionEffect(20 * 60 * 60 * 3, 3));
}

function showWithDelay(player as IPlayer, lang as string) as void {
  // Look the player up again after the delay - the captured wrapper can outlive its entity
  val playerUuid = player.uuid;
  IWorld.getFromID(0).catenation().sleep(20 * 10).then(function (world, ctx) {
    val p = server.getPlayerByUUID(playerUuid);
    if (isNull(p)) return;
    p.sendRichTextMessage(crafttweaker.text.ITextComponent.fromTranslation(lang));
  }).start();
}
