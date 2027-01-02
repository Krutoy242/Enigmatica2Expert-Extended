#modloaded quark appliedenergistics2
#loader mixin

import mixin.CallbackInfoReturnable;
import native.appeng.container.implementations.ContainerSkyChest;
import native.appeng.container.slot.AppEngSlot;
import native.net.minecraft.inventory.Container;
import native.net.minecraft.inventory.Slot;

/*
  AppEngSlot extends a plain Slot backed by an empty dummy inventory, so Quark's
  chest buttons find nothing to move items in or out of. Hand Quark the real
  item handler of the [Sky Stone Chest] instead.
*/
#mixin { targets: 'vazkii.quark.base.handler.DropoffHandler$ContainerWrapper' }
zenClass MixinDropoffHandlerContainerWrapper {
  #mixin Static
  #mixin Inject
  #{
  #  method: 'provideWrapper(Lnet/minecraft/inventory/Slot;Lnet/minecraft/inventory/Container;)Lnet/minecraftforge/items/IItemHandler;',
  #  at: { value: 'HEAD' },
  #  cancellable: true
  #}
  function useSkyChestHandler(slot as Slot, container as Container, cir as CallbackInfoReturnable) as void {
    if (!(container instanceof ContainerSkyChest) || !(slot instanceof AppEngSlot)) return;
    val aeSlot = slot as AppEngSlot;
    if (aeSlot.isPlayerSide()) return;
    cir.setReturnValue(aeSlot.getItemHandler());
  }
}
