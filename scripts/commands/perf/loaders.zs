#modloaded zenutils ftblib ftbutilities
#priority 1600
#reloadable

import crafttweaker.data.IData;
import mods.zenutils.command.ZenUtilsCommandSender;
import native.net.minecraft.tileentity.TileEntity;
import native.net.minecraft.util.ITickable;
import native.net.minecraft.util.math.ChunkPos;
import native.net.minecraft.world.WorldServer;

import scripts.do.hand_over_your_items.tellrawItemObj;
import scripts.commands.perf.util.tpMessage;
import scripts.lib.command.richToPlain;
import scripts.lib.command.senderAsPlayerOrNull;

function isChunkLoader(te as TileEntity) as bool {
  return te instanceof native.ic2.core.block.machine.tileentity.TileEntityChunkloader
    || te instanceof native.com.rwtema.extrautils2.tile.TileChunkLoader
    || te instanceof native.lumien.randomthings.tileentity.TileEntityEnderAnchor
    || (
      te instanceof native.mekanism.common.tile.TileEntityQuantumEntangloporter
      && (te as native.mekanism.common.tile.TileEntityQuantumEntangloporter)
        .upgradeComponent
        .getUpgrades(native.mekanism.common.Upgrade.ANCHOR) > 0)
    || (
      te instanceof native.mekanism.common.tile.TileEntityDigitalMiner
      && (te as native.mekanism.common.tile.TileEntityDigitalMiner)
        .upgradeComponent
        .getUpgrades(native.mekanism.common.Upgrade.ANCHOR) > 0)
    || (
      te instanceof native.mekanism.common.tile.TileEntityTeleporter
      && (te as native.mekanism.common.tile.TileEntityTeleporter)
        .upgradeComponent
        .getUpgrades(native.mekanism.common.Upgrade.ANCHOR) > 0)
    || (
      te instanceof native.hellfirepvp.astralsorcery.common.tile.TileRitualLink
      && !isNull((te as native.hellfirepvp.astralsorcery.common.tile.TileRitualLink)
        .getLinkedTo()))
    || (
      te instanceof native.sonar.fluxnetworks.common.tileentity.TileFluxCore
      && (te as native.sonar.fluxnetworks.common.tileentity.TileFluxCore).isForcedLoading());
}

function show(sender as ZenUtilsCommandSender) as IData {
  val player = senderAsPlayerOrNull(sender);
  val isConsole = isNull(player);
  var out = ['§6Chunk Loaders & Tickets:'] as IData;
  var totalTicked = 0;

  for world in server.native.worlds as WorldServer[] {
    val dim = world.provider.dimension;
    var teEntries = [] as IData;
    var ticked = 0;

    for te in world.loadedTileEntityList {
      if (te.isInvalid()) continue;
      if (te instanceof ITickable) ticked += 1;
      if (isChunkLoader(te)) {
        val pos = te.pos;
        val item = scripts.do.portal_spread.utils.blockPosToItem((world as native.net.minecraft.world.World).wrapper, pos);
        teEntries += ['\n  '] as IData + tpMessage(dim, pos.x, pos.y, pos.z, null, [' ', tellrawItemObj(item)]);
      }
    }
    totalTicked += ticked;

    val persistent = world.getPersistentChunks();
    val ticketMods = {} as int[string];
    for rawCpos in persistent.keySet().toArray() {
      val cpos = rawCpos as ChunkPos;
      val seenMods = {} as bool[string];
      for rawTicket in persistent.get(cpos).toArray() {
        val ticket = rawTicket as native.net.minecraftforge.common.ForgeChunkManager.Ticket;
        val modId = ticket.getModId();
        if (isNull(seenMods[modId])) {
          seenMods[modId] = true;
          ticketMods[modId] = isNull(ticketMods[modId]) ? 1 : ticketMods[modId] + 1;
        }
      }
    }

    var ticketSummary = '';
    for modId, cnt in ticketMods {
      ticketSummary ~= ` ${modId}=${cnt}`;
    }
    if (ticked == 0 && teEntries.asList().length == 0 && ticketSummary.length == 0) continue;

    out += [`\n§8Dim §7${dim}§8 ticked TEs: §7${ticked}` ~ (ticketSummary.length > 0 ? ` §6Tickets:${ticketSummary}` : '')] as IData;
    if (teEntries.asList().length > 0) out += teEntries;
  }

  out += [
    `\n§8Total ticked TileEntities: §7${totalTicked}`,
    isConsole ? '' : '\n§7(Click §6⚑§7 to teleport)',
  ] as IData;

  if (isConsole) {
    sender.sendMessage(richToPlain(out));
    return null;
  }
  return out;
}
