#modloaded cyclicmagic
#loader mixin
#sideonly client

import native.java.lang.Object;

/*
Hide Cyclic Sleeping Mat's stale "Right-Click to toggle: Spawnpoint Off" tooltip line on client
(func_77624_a is @SideOnly(Side.CLIENT) and stripped on dedicated servers).
*/
#mixin { targets: 'com.lothrazar.cyclicmagic.item.sleep.ItemSleepingMat' }
zenClass MixinItemSleepingMatClient {
  #mixin Redirect
  #{
  #  method: 'func_77624_a',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Ljava/util/List;add(Ljava/lang/Object;)Z'
  #  }
  #}
  function skipSpawnToggleTooltip(list as [Object], line as Object) as bool {
    return true;
  }
}
