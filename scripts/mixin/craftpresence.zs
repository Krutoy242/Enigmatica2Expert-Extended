#modloaded craftpresence
#loader mixin
#sideonly client

// CraftPresence binds its config GUI to `~` (KEY_GRAVE, 41) by default,
// clashing with FTB Quests (`key_key.ftbquests.quests:41`).
// Skip keybind registration entirely so the `~` key is left to the quest book.
#mixin { targets: 'com.gitlab.cdagaming.craftpresence.utils.CommandUtils' }
zenClass MixinCommandUtils {
  #mixin Static
  #mixin Inject { method: 'registerKeybinds', at: { value: 'HEAD' }, cancellable: true }
  function skipRegisterKeybinds(ci as mixin.CallbackInfo) as void {
    ci.cancel();
  }
}
