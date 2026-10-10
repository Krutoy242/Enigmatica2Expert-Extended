#modloaded plustic conarm

import native.landmaster.plustic.api.Toggle;
import native.net.minecraft.entity.player.EntityPlayer;
import native.net.minecraft.item.ItemStack;

import scripts.mixin.plustic.shared.ToggleBridge;

// ===========================================================================
// Toggleable material traits — PlusTiC "Toggle Modifiers" GUI registration
// ===========================================================================
// Add a material trait id to the matching list and it becomes a switch in
// PlusTiC's Toggle Modifiers screen (keybind name: key.plustic_toggle_gui.desc):
//
//   armorTraitIds — the armor-side mixin (scripts/mixin/plustic/toggle.zs)
//                   mirrors the trait into ConArm's ability list so the GUI
//                   shows it; the switch state is read back per player through
//                   armorTraitDisabled() (scripts/cot/toggleTraits.zs).
//   toolTraitIds  — PlusTiC toggles these through item NBT; read them with
//                   toolTraitDisabled().
//
// New custom material = one line here. The whole file is skipped without PlusTiC.

static armorTraitIds as [string] = [
  'quantum_power_armor',
];
static toolTraitIds as [string] = [
  'quantum_power',
];

function registerArmorTrait(id as string) as void {
  armorTraitIds.add(id);
  Toggle.addToggleable('\\' ~ id);
}

function registerToolTrait(id as string) as void {
  toolTraitIds.add(id);
  Toggle.addToggleable(id);
}

// Hand the IDs and the state readers to the mixins (see shared.zs).
ToggleBridge.armorTraitIds = function () as string[] {
  return armorTraitIds;
};
ToggleBridge.isArmorDisabled = function (player as EntityPlayer, id as string) as bool {
  return Toggle.isArmorAbilityDisabled(player, id);
};
ToggleBridge.isToolDisabled = function (stack as ItemStack, id as string) as bool {
  return !Toggle.getToggleState(stack, id);
};

for id in armorTraitIds {
  Toggle.addToggleable('\\' ~ id);
}
for id in toolTraitIds {
  Toggle.addToggleable(id);
}
