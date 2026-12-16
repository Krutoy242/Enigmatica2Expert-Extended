#modloaded zenutils ftblib ftbutilities
#priority 1500
#reloadable

import crafttweaker.data.IData;
import mods.zenutils.command.ZenUtilsCommandSender;
import native.net.minecraft.util.math.ChunkPos;
import native.net.minecraft.world.WorldServer;
import native.net.minecraft.world.chunk.Chunk;
import native.net.minecraft.world.gen.ChunkProviderServer;
import scripts.lib.command.senderAsPlayerOrNull;

function show(sender as ZenUtilsCommandSender) as IData {
  val player = senderAsPlayerOrNull(sender);
  val lines = ['§6Chunk Unload Audit:'] as [string];

  for world in server.native.worlds as WorldServer[] {
    val cp = world.getChunkProvider() as ChunkProviderServer;
    val pcm = world.getPlayerChunkMap();
    val persistent = world.getPersistentChunks();
    val dim = world.provider.dimension;

    var total = 0;
    var byPlayer = 0;
    var ticketOnly = 0;
    var ticketAll = 0;
    var bySpawn = 0;
    var spawnAll = 0;
    var queued = 0;
    var orphans = 0;
    val ticketMods = {} as int[string];
    val orphanSamples = [] as [string];

    for rawChunk in cp.loadedChunks.toArray() {
      total += 1;
      val chunk = rawChunk as Chunk;
      val cx = chunk.x;
      val cz = chunk.z;
      val cpos = ChunkPos(cx, cz);
      val isSpawn = !world.provider.canDropChunk(cx, cz);
      val hasTicket = persistent.containsKey(cpos);
      if (isSpawn) spawnAll += 1;
      if (hasTicket) {
        ticketAll += 1;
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

      if (pcm.contains(cx, cz)) {
        byPlayer += 1;
      }
      else if (hasTicket) {
        ticketOnly += 1;
      }
      else if (isSpawn) {
        bySpawn += 1;
      }
      else if (chunk.unloadQueued) {
        queued += 1;
      }
      else {
        orphans += 1;
        if (orphanSamples.length < 10) {
          var teCount = 0;
          for _pos, _te in chunk.tileEntityMap { teCount += 1; }
          orphanSamples.add(`(${cx},${cz} te=${teCount} pop=${chunk.isTerrainPopulated()} light=${chunk.isLightPopulated()})`);
        }
      }
    }

    if (total == 0) continue;
    lines.add(`§7Dim ${dim}: total=§f${total} §aPMap=${byPlayer} §6Ticket=${ticketOnly}(all=${ticketAll}) §bSpawn=${bySpawn}(all=${spawnAll}) §eQueued=${queued} §cORPHAN=${orphans} §8(saveOff=${world.disableLevelSaving})`);

    for modId, cnt in ticketMods {
      lines.add(`  §6Ticket[${modId}]: ${cnt}`);
    }
    if (orphanSamples.length > 0) {
      var sampleStr = '  §cOrphans: ';
      for s in orphanSamples { sampleStr ~= s ~ ' '; }
      lines.add(sampleStr);
    }
  }

  if (isNull(player)) {
    for l in lines { sender.sendMessage(l); }
    return null;
  }
  var out = [] as IData;
  for i, l in lines { out += [(i > 0 ? '\n' : '') ~ l] as IData; }
  return out;
}
