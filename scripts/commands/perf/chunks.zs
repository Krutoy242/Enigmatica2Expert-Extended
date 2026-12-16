#modloaded zenutils ftblib ftbutilities
#priority 1500
#reloadable

import crafttweaker.data.IData;
import crafttweaker.player.IPlayer;
import crafttweaker.util.Math.floor;
import mods.zenutils.NetworkHandler;
import mods.zenutils.command.ZenUtilsCommandSender;
import native.com.feed_the_beast.ftblib.lib.math.ChunkDimPos;
import native.com.feed_the_beast.ftbutilities.data.ClaimedChunks;
import native.java.util.HashSet;
import native.net.minecraft.util.math.ChunkPos;
import native.net.minecraft.world.WorldServer;
import native.net.minecraft.world.chunk.Chunk;
import native.net.minecraft.world.gen.ChunkProviderServer;

import scripts.commands.perf.loaders.isChunkLoader;

function show(sender as ZenUtilsCommandSender, player as IPlayer, isConsole as bool) as IData {
  var worldsList = [] as IData;
  var totalChunksLoaded = 0;
  val titlesList = [] as [string];

  for world in server.native.worlds as WorldServer[] {
    val cp = world.getChunkProvider() as ChunkProviderServer;
    val rawChunks = cp.loadedChunks.toArray();
    val chunkCount = rawChunks.length;
    if (chunkCount <= 0) continue;
    totalChunksLoaded += chunkCount;

    val dim = world.provider.dimension;
    val pcm = world.getPlayerChunkMap();
    val persistent = world.getPersistentChunks();

    val anchorSet = HashSet();
    for te in world.loadedTileEntityList {
      if (te.isInvalid()) continue;
      if (isChunkLoader(te)) {
        val pos = te.pos;
        anchorSet.add(ChunkPos.asLong(floor(pos.x as double / 16.0), floor(pos.z as double / 16.0)));
      }
    }

    val chunks = intArrayOf(chunkCount * 2);
    val claims = intArrayOf(chunkCount, 0);
    val flags = intArrayOf(chunkCount, 0);

    for j in 0 .. chunkCount {
      val chunk = rawChunks[j] as Chunk;
      val cx = chunk.x;
      val cz = chunk.z;
      chunks[j * 2] = cx;
      chunks[j * 2 + 1] = cz;

      val cpos = ChunkPos(cx, cz);
      var f = 0;
      if (pcm.contains(cx, cz)) f += 1;
      if (persistent.containsKey(cpos)) f += 2;
      if (!world.provider.canDropChunk(cx, cz)) f += 4;
      if (chunk.unloadQueued) f += 8;
      if (anchorSet.contains(ChunkPos.asLong(cx, cz))) f += 16;
      flags[j] = f;

      val ccInst = ClaimedChunks.instance;
      if (!isNull(ccInst)) {
        val claimedChunk = ccInst.getChunk(ChunkDimPos(cx, cz, dim));
        if (!isNull(claimedChunk)) {
          val title = claimedChunk.team.commandTitle.unformattedText;
          var titleIdx = -1;
          for k, t in titlesList {
            if (t == title) {
              titleIdx = k;
              break;
            }
          }
          if (titleIdx < 0) {
            titleIdx = titlesList.length;
            titlesList.add(title);
          }
          claims[j] = titleIdx * 2 + 1 + (claimedChunk.forced ? 1 : 0);
        }
      }
    }

    worldsList += [{
      dim   : dim,
      chunks: chunks,
      claims: claims,
      flags : flags,
    }] as IData;
  }

  var titles = [] as IData;
  for title in titlesList { titles += [title] as IData; }

  send(player, {
    worlds: worldsList,
    titles: titles,
  });

  if (isConsole) {
    sender.sendMessage(`Sent /perf chunks (${totalChunksLoaded} chunks, viewDistance=${server.native.playerList.viewDistance}) to ${player.name}`);
    return null;
  }

  return [
    `§7Total loaded chunks: §3${totalChunksLoaded}`,
    `\n§7View distance: §3${server.native.playerList.viewDistance}`,
  ];
}

function send(player as IPlayer, data as IData) as void {
  if (utils.DEBUG) utils.log(`🌍 sent to client:\n${data.asString()}`);
  NetworkHandler.sendTo('perf_chunks',
    player, function (b) { b.writeData(data); });
}
