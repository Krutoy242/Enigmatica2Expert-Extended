#modloaded ftbquests
#loader mixin
#sideonly client

import mixin.CallbackInfo;
import native.net.minecraft.client.Minecraft;

/*
Prevent MessageChangedTeam.onMessage NPE when a team-change packet executes on
the client thread after a login disconnect has cleared Minecraft.player.
*/
#mixin { targets: 'com.feed_the_beast.ftbquests.net.MessageChangedTeam' }
zenClass MixinMessageChangedTeam {
  #mixin Inject { method: 'onMessage', at: { value: 'HEAD' }, cancellable: true }
  function guardNullPlayer(ci as CallbackInfo) as void {
    if (isNull(Minecraft.getMinecraft().player)) {
      ci.cancel();
    }
  }
}
