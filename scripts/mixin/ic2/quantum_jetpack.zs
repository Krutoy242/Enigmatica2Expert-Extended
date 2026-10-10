#modloaded ic2 plustic conarm
#loader mixin

import native.ic2.core.item.armor.jetpack.IJetpack;
import native.ic2.core.ref.ItemName;
import native.net.minecraft.entity.player.EntityPlayer;
import native.net.minecraft.item.ItemStack;
import native.net.minecraft.world.World;
import native.xyz.phanta.tconevo.capability.PowerWrapper;

import scripts.mixin.plustic.shared.ToggleBridge;

// Makes IC2's own JetpackHandler fly our ConArm quantum chestplate 1:1
// (physics, hover toggle, sound, height cap — all native JetpackLogic).
//
// Why two mechanisms:
// - RECOGNITION (hasJetpack/getJetpack/handles/getMaxCharge) is injected with
//   ModifyReturnValue (returnValue + stack only). Hands IC2 its own quantum
//   chestplate item as the IJetpack delegate, so every flight number
//   (power 1.0, drop 5%, hover 0.1, divisor 0.9) is identical.
// - ENERGY is bridged at the consumption sites inside JetpackLogic.useJetpack
//   (WrapOperation on getChargeLevel/drainEnergy). The ZS->mixin bridge does
//   not deliver primitive injector args (proven live: canUse(1e9 EU) answered
//   true on a 791k RF chest), so injectors taking doubles/ints/bools are dead
//   code here — both redirects capture objects only (jetpack, stack) and read
//   the hover flag back from stack NBT. Honest pack rate 1 EU = 4 RF:
//   8 EU = 32 RF per tick, 7 EU = 28 RF hovering (IC2's own +6 overhead incl).
//
// Match: registry `conarm:chestplate` + `quantum_power_armor` in the Traits
// list (equipped ids are chestplate/helmet/leggings/boots, NOT `_core` parts).
// Switching the trait off in PlusTiC's Toggle Modifiers GUI stops the flight:
// onArmorTick is cancelled for that player (only it knows the player, whereas
// hasJetpack/getJetpack only see the stack).

#mixin { targets: 'ic2.core.item.armor.jetpack.JetpackHandler' }
zenClass MixinQuantumJetpackFlight {
  #mixin Static
  #mixin ModifyReturnValue { method: 'hasJetpack', at: { value: 'RETURN' } }
  function quantumCountsAsJetpack(orig as bool, stack as ItemStack) as bool {
    if (orig) return true;
    if (stack.isEmpty()) return false;
    val item = stack.getItem();
    if (isNull(item) || isNull(item.registryName)) return false;
    if (item.registryName.namespace != 'conarm' || item.registryName.path != 'chestplate') return false;
    // Precise marker: our CoT trait id in the armor's Traits list
    // (verified live: ["tconevo.energized2_armor","quantum_power_armor",...]).
    if (!stack.hasTagCompound()) return false;
    val tag = stack.getTagCompound();
    if (!tag.hasKey('Traits')) return false;
    val tl = tag.getTagList('Traits', 8);
    var found = false;
    for j in 0 .. tl.tagCount() {
      if (tl.getStringTagAt(j) == 'quantum_power_armor') {
        found = true;
      }
    }
    return found;
  }

  #mixin Static
  #mixin ModifyReturnValue { method: 'getJetpack', at: { value: 'RETURN' } }
  function quantumJetpackDelegate(orig as IJetpack, stack as ItemStack) as IJetpack {
    if (stack.isEmpty()) return orig;
    val item = stack.getItem();
    if (!isNull(item) && item instanceof IJetpack) return orig;
    if (isNull(item) || isNull(item.registryName)) return orig;
    if (item.registryName.namespace != 'conarm' || item.registryName.path != 'chestplate') return orig;
    if (!stack.hasTagCompound()) return orig;
    val tag = stack.getTagCompound();
    if (!tag.hasKey('Traits')) return orig;
    val tll = tag.getTagList('Traits', 8);
    var found2 = false;
    for j in 0 .. tll.tagCount() {
      if (tll.getStringTagAt(j) == 'quantum_power_armor') {
        found2 = true;
      }
    }
    if (!found2) return orig;
    return ItemName.quantum_chestplate.getInstance();
  }

  // ElectricItem routes charge queries through backup managers whose
  // handles() returns true. Our stack is RF-native, so claim it.
  #mixin ModifyReturnValue { method: 'handles', at: { value: 'RETURN' } }
  function quantumHandles(orig as bool, stack as ItemStack) as bool {
    if (orig) return true;
    if (stack.isEmpty()) return false;
    val item = stack.getItem();
    if (isNull(item) || isNull(item.registryName)) return false;
    if (item.registryName.namespace != 'conarm' || item.registryName.path != 'chestplate') return false;
    return true;
  }

  #mixin ModifyReturnValue { method: 'getMaxCharge', at: { value: 'RETURN' } }
  function quantumMaxCharge(orig as double, stack as ItemStack) as double {
    if (stack.isEmpty()) return orig;
    val item = stack.getItem();
    if (isNull(item) || isNull(item.registryName)) return orig;
    if (item.registryName.namespace != 'conarm' || item.registryName.path != 'chestplate') return orig;
    val pw = PowerWrapper.wrap(stack);
    if (isNull(pw)) return orig;
    return pw.getEnergyMax() as double / 4.0;
  }
}

// Cancels flight when the trait is switched off in PlusTiC's GUI.
#mixin { targets: 'ic2.core.item.armor.jetpack.JetpackLogic' }
zenClass MixinQuantumJetpackToggle {
  #mixin Static
  #mixin Inject { method: 'onArmorTick', at: { value: 'HEAD' }, cancellable: true }
  function skipDisabledQuantumFlight(world as World, player as EntityPlayer, stack as ItemStack, jetpack as IJetpack, ci as mixin.CallbackInfo) as void {
    val check = ToggleBridge.isArmorDisabled;
    if (!isNull(check) && check(player, 'quantum_power_armor')) {
      ci.cancel();
    }
  }
}

#mixin { targets: 'ic2.core.item.armor.ItemArmorQuantumSuit' }
zenClass MixinQuantumSuitEnergy {
  // Inject (HEAD, cancellable) delivers full signatures incl. primitives —
  // proven by botania's (mouseX as int, mouseY as int, cir). Only our chest
  // is intercepted (registry + Traits); real IC2 suits fall through to orig.
  #mixin Inject { method: 'getChargeLevel', at: { value: 'HEAD' }, cancellable: true }
  function quantumLevel(stack as ItemStack, cir as mixin.CallbackInfoReturnable) as void {
    if (stack.isEmpty()) return;
    val item = stack.getItem();
    if (isNull(item) || isNull(item.registryName)) return;
    if (item.registryName.namespace != 'conarm' || item.registryName.path != 'chestplate') return;
    val pw = PowerWrapper.wrap(stack);
    if (isNull(pw)) {
      cir.setReturnValue(0.0);
      return;
    }
    if (pw.getEnergyMax() <= 0) {
      cir.setReturnValue(0.0);
      return;
    }
    cir.setReturnValue(pw.getEnergy() as double / pw.getEnergyMax() as double);
  }

  #mixin Inject { method: 'drainEnergy', at: { value: 'HEAD' }, cancellable: true }
  function quantumDrain(stack as ItemStack, amount as int, cir as mixin.CallbackInfoReturnable) as void {
    if (stack.isEmpty()) return;
    val item = stack.getItem();
    if (isNull(item) || isNull(item.registryName)) return;
    if (item.registryName.namespace != 'conarm' || item.registryName.path != 'chestplate') return;
    // amount is useJetpack's consume (2, 1 hovering); +6 is IC2's own quantum
    // overhead from the bypassed original. Honest rate 1 EU = 4 RF.
    val rf = (amount + 6) * 4;
    val pw = PowerWrapper.wrap(stack);
    if (isNull(pw)) {
      cir.setReturnValue(false);
      return;
    }
    if (pw.getEnergy() < rf) {
      cir.setReturnValue(false);
      return;
    }
    cir.setReturnValue(pw.extract(rf, true, true) >= rf);
  }
}
