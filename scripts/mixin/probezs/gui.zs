#modloaded probezs
#loader mixin
#sideonly client

/*
Boot-time world auto-join is owned by the e2ee-agent mod now (socket join
or menu-time e2ee-world.txt read). This mixin is intentionally dead — kept
(not deleted) so the hook point stays documented, and so no second join
can ever race the mod's.
*/
#mixin { targets: 'net.minecraft.client.gui.GuiScreen' }
zenClass MixinGuiScreenAutoJoin {
  // setWorldAndResolution — hook disabled, body removed on purpose.
  // #mixin Inject { method: 'func_146280_a', at: { value: 'RETURN' } }
  // function onSetWorldAndResolution(mc as Minecraft, width as int, height as int, ci as CallbackInfo) as void {
  //   scripts.mixin.probezs.shared.Op.tryAutoJoinWorld();
  // }
}
