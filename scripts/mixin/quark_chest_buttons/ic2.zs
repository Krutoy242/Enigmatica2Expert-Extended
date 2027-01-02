#modloaded quark ic2
#loader mixin

import mixin.CallbackInfoReturnable;
import native.ic2.core.block.storage.box.TileEntityStorageBox;
import native.net.minecraft.tileentity.TileEntity;

/*
  Quark only shows its chest buttons for blocks or tiles with 'chest' in their id,
  or for blocks listed in quark.cfg. Every IC2 machine shares the 'ic2:te' block id
  and the same DynamicGui class, so neither config list can single out storage boxes.
  Accept them by tile class instead.
*/
#mixin { targets: 'vazkii.quark.management.feature.ChestButtons' }
zenClass MixinChestButtons {
  #mixin Static
  #mixin Inject { method: 'overriddenDropoff', at: { value: 'HEAD' }, cancellable: true }
  function acceptIC2StorageBox(tile as TileEntity, cir as CallbackInfoReturnable) as void {
    if (tile instanceof TileEntityStorageBox) cir.setReturnValue(true);
  }
}
