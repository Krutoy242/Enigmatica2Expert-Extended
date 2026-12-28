#modloaded universaltweaks
#loader mixin

import mixin.Operation;
import native.mod.acgaming.universaltweaks.tweaks.misc.timeouts.UTTimeoutManager;
import native.net.minecraft.network.NetHandlerPlayServer;
import native.net.minecraft.util.text.ITextComponent;

/*
Work around UniversalTweaks' UTServerReadTimeoutMixin bug: it compares
System.currentTimeMillis() against NetHandlerPlayServer.field_194402_f,
which vanilla stores as System.nanoTime() / 1000000L. That difference is
always ~56 years >= readTimeoutMillis, so vanilla's 15s keepAlive timeout
still disconnects players during heavy logins (e.g. Scannable's lookup
table rebuild + shaders / RD 64). Keep vanilla's 15s keepAlive heartbeat
intact and gate only the timeout disconnect() call (ordinal 2 in
func_73660_a) using NetHandlerPlayServer's own monotonic clock
(func_147363_d) against UTTimeoutManager.readTimeoutMillis (stays 0 when
UT's Connection Timeouts Toggle is disabled, falling back to vanilla's 15s).
*/
#mixin { targets: 'net.minecraft.network.NetHandlerPlayServer', priority: 1100 }
zenClass MixinNetHandlerPlayServer {
  #mixin WrapOperation
  #{
  #  method: 'func_73660_a',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/network/NetHandlerPlayServer;func_194028_b(Lnet/minecraft/util/text/ITextComponent;)V',
  #    ordinal: 2
  #  }
  #}
  function fixKeepAliveReadTimeout(instance as NetHandlerPlayServer, reason as ITextComponent, original as Operation) as void {
    val timeout as int = (UTTimeoutManager.readTimeoutMillis / 1000l) as int;
    val elapsed as int = ((this0.func_147363_d() - this0.field_194402_f) / 1000l) as int;
    if (timeout > 15) {
      if (elapsed < timeout) {
        return;
      }
    }
    original.call(instance, reason);
  }
}
