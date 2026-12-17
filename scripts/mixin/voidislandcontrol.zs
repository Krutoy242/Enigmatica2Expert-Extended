#modloaded voidislandcontrol gamestages
#loader mixin

import native.net.darkhax.gamestages.GameStageHelper;
import native.java.util.UUID;
import native.com.bartz24.voidislandcontrol.EventHandler;
import native.com.bartz24.voidislandcontrol.api.IslandManager;
import native.com.bartz24.voidislandcontrol.api.IslandPos;
import native.com.bartz24.voidislandcontrol.api.event.IslandCreateEvent;
import native.net.minecraftforge.common.MinecraftForge;
import native.net.minecraft.server.MinecraftServer;
import native.net.minecraft.command.ICommandSender;
import native.net.minecraft.entity.player.EntityPlayerMP;
import native.net.minecraft.util.math.BlockPos;
import native.net.minecraft.util.text.TextComponentString;
import native.net.minecraft.world.World;
import native.com.bartz24.voidislandcontrol.config.ConfigOptions;
import mixin.CallbackInfo;
import native.net.minecraft.world.storage.WorldInfo;
import native.net.minecraft.world.WorldType;
import native.net.minecraftforge.fml.common.gameevent.PlayerEvent.PlayerLoggedInEvent;
import native.net.minecraftforge.fml.common.gameevent.PlayerEvent.PlayerRespawnEvent;

#mixin { targets: 'com.bartz24.voidislandcontrol.AdminCommand' }
zenClass MixinAdminCommand {
  #mixin Inject { method: 'func_184881_a', at: { value: 'HEAD' }, cancellable: true }
  function checkDimension(server as MinecraftServer, sender as ICommandSender, args as string[], ci as CallbackInfo) as void {
    val entity = sender.getCommandSenderEntity();
    if (isNull(entity) || !(entity instanceof EntityPlayerMP)) {
      sender.sendMessage(TextComponentString('Only players can run this command.'));
      ci.cancel();
      return;
    }
    val player = entity as EntityPlayerMP;

    if (player.dimension != ConfigOptions.worldGenSettings.baseDimension) {
      player.sendMessage(TextComponentString('You are not in a void world.'));
      ci.cancel();
    }
  }

  #mixin Static
  #mixin Inject
  #{
  #  method: 'assign',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lcom/bartz24/voidislandcontrol/api/IslandManager;tpPlayerToPosSpawn(Lnet/minecraft/entity/player/EntityPlayer;Lnet/minecraft/util/math/BlockPos;Lcom/bartz24/voidislandcontrol/api/IslandPos;)V',
  #    shift: 'AFTER'
  #  }
  #}
  function notifyAssign(player as EntityPlayerMP, args as string[], ci as CallbackInfo) as void {
    val target = player.getEntityWorld().getPlayerEntityByName(args[1]) as EntityPlayerMP;
    if (isNull(target)) return;
    val pos = IslandManager.getPlayerIsland(target.getGameProfile().getId());
    if (!isNull(pos)) {
      MinecraftForge.EVENT_BUS.post(IslandCreateEvent(target, pos));
    }
  }

  #mixin Redirect
  #{
  #  method: 'func_184881_a',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/world/storage/WorldInfo;func_76067_t()Lnet/minecraft/world/WorldType;'
  #  }
  #}
  function disableOldCheck(info as WorldInfo) as WorldType {
    // This ensures the original `if` condition `!(... instanceof WorldTypeVoid)` always evaluates to false,
    // effectively disabling the old check.
    return scripts.mixin.voidislandcontrol_shared.worldTypeVoidDummy;
  }
}

#mixin { targets: 'com.bartz24.voidislandcontrol.PlatformCommand' }
zenClass MixinPlatformCommand {
  // Skyblock players keep access to `home`/`spawn` from anywhere if something drops them outside
  // the void dimension; non-Skyblockers in Dim 3 can only run `create`, `join`, or help.
  #mixin Inject { method: 'func_184881_a', at: { value: 'HEAD' }, cancellable: true }
  function checkDimension(server as MinecraftServer, sender as ICommandSender, args as string[], ci as CallbackInfo) as void {
    val entity = sender.getCommandSenderEntity();
    if (isNull(entity) || !(entity instanceof EntityPlayerMP)) {
      sender.sendMessage(TextComponentString('Only players can run this command.'));
      ci.cancel();
      return;
    }
    val player = entity as EntityPlayerMP;

    val sub = args.length > 0 ? args[0].trim() : '';
    val isVoidDim = player.dimension == ConfigOptions.worldGenSettings.baseDimension;
    val isSkyblocker = GameStageHelper.hasStage(player, 'skyblock');

    if (sub == 'spawn' && IslandManager.CurrentIslandsList.length == 0) {
      if (!isVoidDim && !isSkyblocker) {
        player.sendMessage(TextComponentString('You are not in a void world.'));
      }
      else if (!isSkyblocker) {
        player.sendMessage(TextComponentString('You need to start Skyblock first (`/island create` or `/island join`).'));
      }
      else {
        player.sendMessage(TextComponentString('No spawn island exists yet.'));
      }
      ci.cancel();
      return;
    }

    if (!isVoidDim) {
      if (!(isSkyblocker && (sub == 'home' || sub == 'spawn'))) {
        player.sendMessage(TextComponentString('You are not in a void world.'));
        ci.cancel();
      }
      return;
    }

    if (!isSkyblocker && sub != '' && sub != 'create' && sub != 'join') {
      player.sendMessage(TextComponentString('You need to start Skyblock first (`/island create` or `/island join`).'));
      ci.cancel();
      return;
    }

    if (sub == 'create') {
      // Prevent PlatformCommand.execute from posting IslandCreateEvent on a failed create.
      if (IslandManager.playerHasIsland(player.getGameProfile().getId())) {
        if (!isSkyblocker) {
          player.sendMessage(TextComponentString('You already have an island! Run `/gamestage add @p skyblock` to re-enable Skyblock mode.'));
        }
        else {
          player.sendMessage(TextComponentString('You already have an island!'));
        }
        ci.cancel();
        return;
      }

      // In an Overworld-started world, CurrentIslandsList is empty until the (0,0) spawn island
      // is seeded; without this, the first `/island create` crashes with IndexOutOfBoundsException.
      if (IslandManager.CurrentIslandsList.length == 0
        && args.length <= 2
        && ConfigOptions.islandSettings.allowIslandCreation
        && !IslandManager.worldOneChunk) {
        val world = sender.getEntityWorld();
        val spawn = BlockPos(0, ConfigOptions.islandSettings.islandYLevel, 0);
        IslandManager.CurrentIslandsList.add(IslandPos(0, 0, [] as UUID[]));
        EventHandler.createSpawn(player, world, spawn);
      }
    }
  }

  #mixin Static
  #mixin Inject
  #{
  #  method: 'joinPlatform',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lcom/bartz24/voidislandcontrol/api/IslandManager;tpPlayerToPosSpawn(Lnet/minecraft/entity/player/EntityPlayer;Lnet/minecraft/util/math/BlockPos;Lcom/bartz24/voidislandcontrol/api/IslandPos;)V',
  #    shift: 'AFTER'
  #  }
  #}
  function notifyJoin(player as EntityPlayerMP, args as string[], world as World, ci as CallbackInfo) as void {
    val pos = IslandManager.getPlayerIsland(player.getGameProfile().getId());
    if (!isNull(pos)) {
      MinecraftForge.EVENT_BUS.post(IslandCreateEvent(player, pos));
    }
  }

  #mixin Redirect
  #{
  #  method: 'func_184881_a',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/world/storage/WorldInfo;func_76067_t()Lnet/minecraft/world/WorldType;'
  #  }
  #}
  function disableOldCheck(info as WorldInfo) as WorldType {
    return scripts.mixin.voidislandcontrol_shared.worldTypeVoidDummy;
  }
}

#mixin { targets: 'com.bartz24.voidislandcontrol.EventHandler' }
zenClass MixinEventHandler {
  // Never auto-create islands or overwrite spawns for Overworld visitors or players who
  // already own an island (e.g. via `/island create`).
  #mixin Inject { method: 'playerLogin', at: { value: 'HEAD' }, cancellable: true }
  function guardPlayerLogin(event as PlayerLoggedInEvent, ci as CallbackInfo) as void {
    if (event.player.dimension != ConfigOptions.worldGenSettings.baseDimension
      || GameStageHelper.hasStage(event.player, 'overworld')
      || IslandManager.playerHasIsland(event.player.getGameProfile().getId())) {
      ci.cancel();
    }
  }

  #mixin Redirect
  #{
  #  method: 'playerLogin',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/world/storage/WorldInfo;func_76067_t()Lnet/minecraft/world/WorldType;'
  #  }
  #}
  function disableWorldTypeCheckInLogin(info as WorldInfo) as WorldType {
    return scripts.mixin.voidislandcontrol_shared.worldTypeVoidDummy;
  }

  #mixin Redirect
  #{
  #  method: 'playerUpdate',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/world/storage/WorldInfo;func_76067_t()Lnet/minecraft/world/WorldType;'
  #  }
  #}
  function disableWorldTypeCheckInUpdate(info as WorldInfo) as WorldType {
    return scripts.mixin.voidislandcontrol_shared.worldTypeVoidDummy;
  }

  /*
    Dying in a dimension that forbids respawning (Spectre, Deep Dark, ...) makes Forge respawn
    the player in the Overworld, and it fires no PlayerChangedDimensionEvent for that. Gating on
    the dimension here left Skyblock players stranded, because this handler is what sends them
    back to their island. Gate on the game stage instead - the world type check the mixins above
    disable is what used to keep everyone else out.
  */
  #mixin Inject { method: 'onPlayerRespawn', at: { value: 'HEAD' }, cancellable: true }
  function checkDimensionInRespawn(event as PlayerRespawnEvent, ci as CallbackInfo) as void {
    if (!GameStageHelper.hasStage(event.player, 'skyblock')
      || IslandManager.CurrentIslandsList.length == 0) {
      ci.cancel();
      return;
    }

    // Dying in a non-respawnable dim drops the player into Overworld, where an old Overworld bed
    // or a forced spawn at Y=88 in air makes getBedSpawnLocation(..., true) return non-null.
    if (event.player.dimension != ConfigOptions.worldGenSettings.baseDimension) {
      val iPos = IslandManager.getPlayerIsland(event.player.getGameProfile().getId());
      var pos = BlockPos(0, ConfigOptions.islandSettings.islandYLevel, 0);
      if (!isNull(iPos)) {
        pos = BlockPos(
          iPos.getX() * ConfigOptions.islandSettings.islandDistance,
          ConfigOptions.islandSettings.islandYLevel,
          iPos.getY() * ConfigOptions.islandSettings.islandDistance
        );
      }
      IslandManager.tpPlayerToPos(event.player, pos, iPos);
      ci.cancel();
    }
  }

  #mixin Redirect
  #{
  #  method: 'onPlayerRespawn',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/world/storage/WorldInfo;func_76067_t()Lnet/minecraft/world/WorldType;'
  #  }
  #}
  function disableWorldTypeCheckInRespawn(info as WorldInfo) as WorldType {
    return scripts.mixin.voidislandcontrol_shared.worldTypeVoidDummy;
  }
}
