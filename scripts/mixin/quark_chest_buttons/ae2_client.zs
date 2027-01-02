#modloaded quark appliedenergistics2
#loader mixin
#sideonly client

import native.appeng.client.gui.implementations.GuiSkyChest;
import native.appeng.container.slot.AppEngSlot;
import native.net.minecraft.client.Minecraft;
import native.net.minecraft.inventory.IInventory;
import native.net.minecraft.inventory.Slot;
import native.vazkii.quark.management.feature.ChestButtons;

/*
  Quark anchors its chest buttons to the player's inventory slot, which it finds
  by comparing Slot.inventory. AE2 hides the player inventory behind a dummy one,
  so report the real inventory for the [Sky Stone Chest].
  Gated on GuiSkyChest being listed under "Forced GUIs" in quark.cfg.
*/
#mixin { targets: 'vazkii.quark.management.feature.ChestButtons' }
zenClass MixinChestButtons {
  #mixin Redirect
  #{
  #  method: 'initGui',
  #  at: {
  #    value: 'FIELD',
  #    target: 'Lnet/minecraft/inventory/Slot;field_75224_c:Lnet/minecraft/inventory/IInventory;',
  #    opcode: 180,
  #    ordinal: 1
  #  }
  #}
  function findSkyChestPlayerSlot(slot as Slot) as IInventory {
    if (!(slot instanceof AppEngSlot)) return slot.inventory;
    val aeSlot = slot as AppEngSlot;
    if (!aeSlot.isPlayerSide()) return slot.inventory;

    val game = Minecraft.getMinecraft();
    if (!(game.currentScreen instanceof GuiSkyChest)) return slot.inventory;
    if (isNull(game.player) || isNull(ChestButtons.classnames)) return slot.inventory;

    val forced = ChestButtons.classnames as [string];
    if (forced has 'appeng.client.gui.implementations.GuiSkyChest') {
      return game.player.inventory;
    }
    return slot.inventory;
  }
}
