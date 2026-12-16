#modloaded zenutils ftblib ftbutilities
#priority 1000
#reloadable

import crafttweaker.data.IData;
import crafttweaker.server.IServer;
import mods.zenutils.command.ZenCommand;
import mods.zenutils.command.ZenUtilsCommandSender;

import scripts.lib.command.isPlayerSender;
import scripts.lib.command.resolveTargetPlayer;

val x = scripts.commands.build.Command('perf');
x.prefix = '§6[§e⚡§6] ';
x.cmd.requiredPermissionLevel = 0;

x.addSubCommand(
  'loaders',
  'information about §lchunk loaders',
  function (command as ZenCommand, server as IServer, sender as ZenUtilsCommandSender, args as string[]) as IData {
    return scripts.commands.perf.loaders.show(sender);
  }
);

x.addSubCommand(
  'chunks',
  'information about §lloaded chunks',
  function (command as ZenCommand, server as IServer, sender as ZenUtilsCommandSender, args as string[]) as IData {
    val fromPlayer = isPlayerSender(sender);
    val player = fromPlayer
      ? resolveTargetPlayer(server, sender, [] as string[], 1)
      : resolveTargetPlayer(server, sender, args, 1);
    if (isNull(player)) {
      sender.sendMessage('§cUsage from console: /perf chunks <player> (sends render packet to target client).');
      return null;
    }
    return scripts.commands.perf.chunks.show(sender, player, !fromPlayer);
  }
);

x.addSubCommand(
  'entities',
  'information about §lloaded entities',
  function (command as ZenCommand, server as IServer, sender as ZenUtilsCommandSender, args as string[]) as IData {
    return scripts.commands.perf.entities.show(sender);
  }
);

x.addSubCommand(
  'claimed',
  'information about §lclaimed chunks',
  function (command as ZenCommand, server as IServer, sender as ZenUtilsCommandSender, args as string[]) as IData {
    var page = 1;
    if (args.length > 1 && args[1].matches('^[1-9]\\d*$')) {
      page = args[1] as int;
    }
    return scripts.commands.perf.claimed.show(sender, page);
  }
);

x.addSubCommand(
  'audit',
  'classify loaded chunks by §lretention cause',
  function (command as ZenCommand, server as IServer, sender as ZenUtilsCommandSender, args as string[]) as IData {
    return scripts.commands.perf.audit.show(sender);
  }
);

x.register();
