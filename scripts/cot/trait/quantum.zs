/*
 * CoT material + ConArm traits for the Quantum armor set (migrated from IC2).
 * Energy buffer comes from TconEvo's energized trait; this modpack uses 1 EU = 4 RF.
 * Each armor piece holds 40M RF — TconEvo's energized-armour trait caps out at
 * 800k, so the capacity is raised just for these traits (scripts/lib/armorEnergy.zs
 * + scripts/mixin/tconevo/energy.zs); no global config is touched.
 *
 * Flight is native IC2, not reimplemented: scripts/mixin/ic2/quantum_jetpack.zs
 * makes JetpackHandler treat our chest as a jetpack and hands it IC2's own
 * quantum chestplate item as the IJetpack delegate — physics, hover toggle
 * (Jump + ModeSwitch/M), JetpackLoop sound, height cap and fallDistance reset
 * are byte-for-byte IC2. Energy is bridged at the honest pack rate 1 EU = 4 RF
 * (8 EU = 32 RF per tick, 7 EU = 28 RF hovering, IC2's own +6 overhead incl).
 *
 * Leggings speed and the boots super-jump are ported line-for-line from IC2's
 * own ItemArmorQuantumSuit (LEGS / FEET branches): identical energy gates,
 * identical key reads through IC2.keyboard (forward / jump / boost), identical
 * moveRelative impulse, identical client-side jumpCharge decay. The few
 * deliberate departures are called out inline.
 *
 * Ability costs mirror IC2 ItemArmorQuantumSuit's EU numbers, scaled down 10x
 * (playtested price; the 40M buffer just means they no longer drain it fast).
 */

#loader contenttweaker
import mods.contenttweaker.conarm.ArmorTraitBuilder;
import mods.contenttweaker.conarm.ExtendedMaterialBuilder;
import mods.contenttweaker.tconstruct.TraitBuilder;
import crafttweaker.entity.IEntityEquipmentSlot;
import crafttweaker.player.IPlayer;
import crafttweaker.potions.IPotion;
import native.net.minecraft.inventory.EntityEquipmentSlot;
import native.net.minecraft.entity.player.EntityPlayer;
import native.net.minecraft.item.ItemStack;
import native.xyz.phanta.tconevo.capability.PowerWrapper;
import native.ic2.core.IC2;
import native.ic2.core.init.MainConfig;
import native.ic2.core.util.ConfigUtil;

import scripts.cot.toggleTraits.armorTraitDisabled;
import scripts.cot.toggleTraits.toolTraitDisabled;

// Trait ids as registered in scripts/lib/toggleTraits.zs — the PlusTiC
// "Toggle Modifiers" GUI switches these on/off (see that file for the mixins).
val ARMOR_TRAIT_ID = 'quantum_power_armor';
val TOOL_TRAIT_ID = 'quantum_power';

val QUANTUM_COLOR = 0x4A8CFF;
val QUANTUM_RADIATION_RESISTANCE = 1.0;

// IC2 keeps the boots' super-jump charge in a plain field on the armor item —
// not in NBT, not per player — so a one-slot array is the exact in-memory
// equivalent here. Only the client side of the jump reads or writes it.
static jumpCharge as double[] = [0.0] as double[];

// IC2 pushes the leggings' sprint counter into the item's NBT on every tick,
// which dirties (and syncs) the equipped stack 20x/second for a value that is
// only read once per 10 ticks. It is a pure throttle, so it lives in memory
// here; the NBT copy is only touched on the 10-tick reset.
static sprintTicker as int[string] = {} as int[string];

// IC2's canonical EU:RF ratio is 1 EU = 4 RF; ability costs below are charged
// against the RF buffer (TconEvo `energized` trait) at that rate. This is NOT
// PowerWrapper's internal bridge ratio (2.5) — that only applies when wrapping
// EU-storing items, while our buffer is RF-native.
val RF_PER_EU = 4;

// Ability costs in EU, copied from IC2's ItemArmorQuantumSuit, scaled inline as
// EU * RF_PER_EU / EU_COST_DIV at each call site. (A helper function can't see
// script globals in this loader, so no eu2rf() wrapper.) IC2 prices are 1:1 at
// 1 EU = 4 RF, then divided by EU_COST_DIV as the playtested price for the 40M
// RF per-piece buffer (see scripts/lib/armorEnergy.zs).
val EU_AIR = 1000;               // helmet: refill air (+200)
val EU_FEED = 1000;              // helmet: auto-eat a Tin Can
val EU_POISON = 10000;           // helmet: cleanse poison    x(amp+1)
val EU_WITHER = 25000;           // helmet: cleanse wither    x(amp+1)
val EU_RADIATION = 10000;        // helmet: cleanse radiation x(amp+1)
val EU_NIGHT_VISION = 1;         // helmet: per active tick
val EU_SPRINT = 1000;            // legs: per 10 sprint ticks
val EU_JUMP = 4000;              // boots: per sprint-jump
val EU_FALL_PER_BLOCK = 20000;   // boots: per block fallen >10
val EU_DAMAGE_PER_POINT = 20000; // chest: per damage point absorbed
val RF_NIGHT_VISION = 1;         // helmet: direct RF/tick (1 EU would truncate to 0)
val EU_COST_DIV = 10;            // cost scaler, see above

// ===========================================================================
// HELPERS
// ===========================================================================

function getStackEnergy(stack as ItemStack) as int {
  val pw = PowerWrapper.wrap(stack);
  if (isNull(pw)) return 0;
  return pw.getEnergy();
}

function extractStackEnergy(stack as ItemStack, amount as int) as int {
  val pw = PowerWrapper.wrap(stack);
  if (isNull(pw)) return 0;
  // PowerWrapper's 2nd flag is commit (inverted into Forge simulate):
  // false = SIMULATE (no-op that still returns the amount), true = for real.
  // Same convention as modifierGen.zs inject(..., true, true).
  return pw.extract(amount, true, true);
}

// Consume `amount` energy only if the stack holds at least that much.
// Returns true when the ability was paid for, false when it must be skipped.
function tryConsumeEnergy(stack as ItemStack, amount as int) as bool {
  if (amount <= 0) return true;
  val pw = PowerWrapper.wrap(stack);
  if (isNull(pw)) return false;
  if (pw.getEnergy() < amount) return false;
  pw.extract(amount, true, true);
  return true;
}

// Clear a potion effect for `baseCost` x (amplifier + 1), matching IC2's scaling,
// but only when the player has it and the stack can pay (otherwise the effect stays).
function tryRemovePotion(stack as ItemStack, player as IPlayer, potion as IPotion, baseCost as int) as void {
  val eff = player.getActivePotionEffect(potion);
  if (isNull(eff)) return;
  if (tryConsumeEnergy(stack, baseCost * (eff.amplifier + 1))) {
    player.removePotionEffect(potion);
  }
}

// ===========================================================================
// ARMOR TRAIT — dispatches behavior by armor slot (head/chest/legs)
// ===========================================================================
val quantum_power_armor = ArmorTraitBuilder.create('quantum_power');
quantum_power_armor.color = QUANTUM_COLOR;
quantum_power_armor.localizedName = game.localize('e2ee.tconstruct.trait.quantum_power_armor.name');
quantum_power_armor.localizedDescription = game.localize('e2ee.tconstruct.trait.quantum_power_armor.description');

quantum_power_armor.onArmorTick = function (trait, armor, world, player) {
  // Whole trait switched off in PlusTiC's Toggle Modifiers GUI.
  if (armorTraitDisabled(player, ARMOR_TRAIT_ID)) return;
  // Motion assists run on BOTH sides (client prediction; server packets would
  // override server-side-only motion). Energy/state changes stay server-side.
  // NOTE: the `armor` callback stack is not trusted for writes — energy always
  // goes through the live equipped-slot handles below.
  val headItem = player.getItemInSlot(head as IEntityEquipmentSlot);
  val chestItem = player.getItemInSlot(chest as IEntityEquipmentSlot);
  val legsItem = player.getItemInSlot(legs as IEntityEquipmentSlot);
  val feetItem = player.getItemInSlot(feet as IEntityEquipmentSlot);

  // Read-only identity of the ticking piece (never used for writes).
  val armorNative = armor.native as ItemStack;

  // --- Helmet path (head slot, server only: air/food/potions replicate) ---
  if (!world.remote && !isNull(headItem) && (headItem.native as ItemStack).isItemEqual(armorNative)) {
    val headLive = (player.native as EntityPlayer).getItemStackFromSlot(EntityEquipmentSlot.HEAD);
    val headTag = headLive.getTagCompound();
    // Once-a-second gate for the work below that IC2 does every tick but does
    // not need to: the feed scan and the night-vision top-up.
    val onceASecond = world.worldInfo.worldTotalTime % 20 == 0;
    if (!isNull(headTag) && (!headTag.hasKey('ncRadiationResistance') || headTag.getDouble('ncRadiationResistance') < QUANTUM_RADIATION_RESISTANCE)) {
      headTag.setDouble('ncRadiationResistance', QUANTUM_RADIATION_RESISTANCE);
      headLive.setTagCompound(headTag);
    }
    // Auto-air refill (IC2 tops up by 200)
    val air = player.air;
    if (air < 100) {
      if (tryConsumeEnergy(headLive, EU_AIR * RF_PER_EU / EU_COST_DIV)) {
        player.setAir(air + 200);
      }
    }

    // Auto-feed only (Filled) Tin Cans. IC2 checks every tick, but needFood is
    // true almost the whole session and each check allocates a CraftTweaker
    // wrapper per inventory slot — once a second is plenty for eating.
    if (onceASecond && player.foodStats.needFood) {
      val inv = player.getPlayerInventoryItemHandler();
      for i in 0 .. player.inventorySize {
        val invStack = player.getInventoryStack(i);
        if (isNull(invStack)) continue;
        if (invStack.definition.id == 'ic2:filled_tin_can') {
          if (tryConsumeEnergy(headLive, EU_FEED * RF_PER_EU / EU_COST_DIV)) {
            inv.extractItem(i, 1, false);
            player.foodStats.addStats(6, 0.6);
            player.world.playSound('entity.player.burp', 'player', player.position.asPosition3f(), 1.0f, 1.0f);
          }
          break;
        }
      }
    }

    // Remove harmful potions — IC2 charges base x(amplifier+1) and only when affordable
    tryRemovePotion(headLive, player, <potion:minecraft:poison>, EU_POISON * RF_PER_EU / EU_COST_DIV);
    tryRemovePotion(headLive, player, <potion:minecraft:wither>, EU_WITHER * RF_PER_EU / EU_COST_DIV);
    tryRemovePotion(headLive, player, <potion:ic2:radiation>, EU_RADIATION * RF_PER_EU / EU_COST_DIV);

    // Night vision: IC2 burns ~1 EU every active tick; batch it — once a second
    // pay 20 ticks' worth and top the effect up when it runs low, so the item
    // NBT is written 20x less often.
    if (onceASecond && tryConsumeEnergy(headLive, RF_NIGHT_VISION * 20)) {
      val nv = player.getActivePotionEffect(<potion:minecraft:night_vision>);
      if (isNull(nv) || nv.duration < 100) {
        player.addPotionEffect(<potion:minecraft:night_vision>.makePotionEffect(300, 0, false, false));
      }
    }
  }

  // --- Chestplate path (chest slot) ---
  // Flight itself is native IC2: scripts/mixin/ic2/quantum_jetpack.zs makes
  // JetpackHandler fly this chest with IC2's own quantum params (physics,
  // hover toggle, sound, height cap) and bridges energy 1 EU = 4 RF.
  // The trait keeps only what IC2's jetpack logic does NOT do: fire immunity
  // (from the quantum chest's own tick) + radiation resistance.
  else if (!isNull(chestItem) && (chestItem.native as ItemStack).isItemEqual(armorNative)) {
    val chestLive = (player.native as EntityPlayer).getItemStackFromSlot(EntityEquipmentSlot.CHEST);
    val chestTag = chestLive.getTagCompound();
    if (!world.remote && !isNull(chestTag) && (!chestTag.hasKey('ncRadiationResistance') || chestTag.getDouble('ncRadiationResistance') < QUANTUM_RADIATION_RESISTANCE)) {
      chestTag.setDouble('ncRadiationResistance', QUANTUM_RADIATION_RESISTANCE);
      chestLive.setTagCompound(chestTag);
    }
    if (!world.remote) {
      player.extinguish(); // IC2 clears fire here for free
    }
  }

  // --- Leggings path (legs slot) ---
  else if (!isNull(legsItem) && (legsItem.native as ItemStack).isItemEqual(armorNative)) {
    val legsLive = (player.native as EntityPlayer).getItemStackFromSlot(EntityEquipmentSlot.LEGS);
    if (!world.remote) {
      val legsTag = legsLive.getTagCompound();
      if (!isNull(legsTag) && (!legsTag.hasKey('ncRadiationResistance') || legsTag.getDouble('ncRadiationResistance') < QUANTUM_RADIATION_RESISTANCE)) {
        legsTag.setDouble('ncRadiationResistance', QUANTUM_RADIATION_RESISTANCE);
        legsLive.setTagCompound(legsTag);
      }
    }
    // IC2 ItemArmorQuantumSuit, LEGS branch, ported 1:1 — same gate, same
    // counter, same speed and the same moveRelative call:
    //   canUse(1000 EU)
    //   && (onGround || inWater)
    //   && forward key held
    //   && (quantumSpeedOnSprint ? sprinting : boost key)
    // then speedTicker++, every 10th tick spend 1000 EU and reset it; speed
    // 0.22, in water 0.1 plus 0.1 lift while the jump key is held. The impulse
    // runs on both sides, exactly like IC2's own armor tick.
    val nSelf = player.native as EntityPlayer;
    val speedOnSprint = world.remote ? ConfigUtil.getBool(MainConfig.get(), 'misc/quantumSpeedOnSprint') : true;
    if (getStackEnergy(legsLive) >= EU_SPRINT * RF_PER_EU / EU_COST_DIV
        && (player.onGround || player.isInWater)
        && IC2.keyboard.isForwardKeyDown(nSelf)
        && (speedOnSprint ? player.isSprinting : IC2.keyboard.isBoostKeyDown(nSelf))) {
      // IC2 discharges ElectricItem on both sides; our buffer is RF and the
      // client's copy is server-authoritative, so the drain stays server-side.
      if (!world.remote) {
        // In-memory counter (pure throttle, see sprintTicker above): item NBT
        // is written only on the 10-tick reset instead of every tick.
        var ticker = 1;
        if (!isNull(sprintTicker[player.name])) {
          ticker = sprintTicker[player.name] + 1;
        }
        if (ticker >= 10) {
          ticker = 0;
          extractStackEnergy(legsLive, EU_SPRINT * RF_PER_EU / EU_COST_DIV);
          val tag = legsLive.getTagCompound();
          if (!isNull(tag)) {
            tag.setInteger('speedTicker', 0);
            legsLive.setTagCompound(tag);
          }
        }
        sprintTicker[player.name] = ticker;
      }
      var speed = 0.22 as float;
      if (player.isInWater) {
        speed = 0.1 as float;
        if (IC2.keyboard.isJumpKeyDown(nSelf)) {
          nSelf.motionY = nSelf.motionY + 0.1;
        }
      }
      nSelf.moveRelative(0.0, 0.0, 1.0, speed);
    }
  }
  // --- Boots path (feet slot) ---
  else if (!isNull(feetItem) && (feetItem.native as ItemStack).isItemEqual(armorNative)) {
    val feetLive = (player.native as EntityPlayer).getItemStackFromSlot(EntityEquipmentSlot.FEET);
    if (!world.remote) {
      val feetTag = feetLive.getTagCompound();
      if (!isNull(feetTag) && (!feetTag.hasKey('ncRadiationResistance') || feetTag.getDouble('ncRadiationResistance') < QUANTUM_RADIATION_RESISTANCE)) {
        feetTag.setDouble('ncRadiationResistance', QUANTUM_RADIATION_RESISTANCE);
        feetLive.setTagCompound(feetTag);
      }
    }
    // IC2 ItemArmorQuantumSuit, FEET branch, ported 1:1 — the super-jump uses
    // Jump + Boost, not sprint:
    //  - server: spend 4000 EU when leaving the ground with Jump + Boost held,
    //    and remember the ground state in the item's NBT;
    //  - client: jumpCharge is 1.0 on the ground with energy, gives a single
    //    3.5x horizontal push, then adds jumpCharge * 0.3 to motionY while
    //    ascending and decays by 0.75 per tick; releasing the keys while it is
    //    below 1.0 resets it to 0.
    val nPlayer = player.native as EntityPlayer;
    if (!world.remote) {
      val groundTag = feetLive.getTagCompound();
      var wasOnGround = true;
      if (!isNull(groundTag) && groundTag.hasKey('wasOnGround')) {
        wasOnGround = groundTag.getBoolean('wasOnGround');
      }
      if (wasOnGround && !player.onGround && IC2.keyboard.isJumpKeyDown(nPlayer) && IC2.keyboard.isBoostKeyDown(nPlayer)) {
        tryConsumeEnergy(feetLive, EU_JUMP * RF_PER_EU / EU_COST_DIV);
      }
      val groundTag2 = feetLive.getTagCompound();
      if (!isNull(groundTag2) && player.onGround != wasOnGround) {
        groundTag2.setBoolean('wasOnGround', player.onGround);
        feetLive.setTagCompound(groundTag2);
      }
    }
    else {
      if (getStackEnergy(feetLive) >= EU_JUMP * RF_PER_EU / EU_COST_DIV && player.onGround) {
        jumpCharge[0] = 1.0;
      }
      val charge = jumpCharge[0];
      if (nPlayer.motionY >= 0.0 && charge > 0.0 && !player.isInWater) {
        if (IC2.keyboard.isJumpKeyDown(nPlayer) && IC2.keyboard.isBoostKeyDown(nPlayer)) {
          if (charge == 1.0) {
            nPlayer.motionX = nPlayer.motionX * 3.5;
            nPlayer.motionZ = nPlayer.motionZ * 3.5;
          }
          nPlayer.motionY = nPlayer.motionY + charge * 0.3;
          jumpCharge[0] = charge * 0.75;
        }
        else if (charge < 1.0) {
          jumpCharge[0] = 0.0;
        }
      }
    }

    // Step assist — NOT part of IC2's quantum boots (kept from the migration).
    // Set on both sides (client prediction), no energy cost change.
    var wantStep = 0.6 as float;
    if (!player.isSneaking && getStackEnergy(feetLive) >= 1 * RF_PER_EU) {
      wantStep = 1.0 as float;
    }
    if (nPlayer.stepHeight != wantStep) {
      nPlayer.stepHeight = wantStep;
    }
  }
};

// --- Boots: fall damage negation ---
quantum_power_armor.onFalling = function (trait, stack, player, evt) {
  if (armorTraitDisabled(player, ARMOR_TRAIT_ID)) return;
  val feetItem = player.getItemInSlot(feet as IEntityEquipmentSlot);
  if (isNull(feetItem)) {
    return;
  }
  val feetNative = (player.native as EntityPlayer).getItemStackFromSlot(EntityEquipmentSlot.FEET);
  if (!feetNative.isItemEqual(stack.native as ItemStack)) {
    return;
  }

  // IC2: blocks beyond 10 cost energy; a fall of <=10 is free (cost resolves to 0)
  val fallBlocks = max(evt.distance as int - 10, 0);
  val cost = fallBlocks * EU_FALL_PER_BLOCK * RF_PER_EU / EU_COST_DIV;
  if (getStackEnergy(feetNative) >= cost) {
    extractStackEnergy(feetNative, cost);
    evt.cancel();
  }
  // If not enough energy, the fall damage goes through
};

// --- Chestplate: damage absorption ---
quantum_power_armor.onHurt = function (trait, stack, player, source, damage, newDamage, evt) {
  if (armorTraitDisabled(player, ARMOR_TRAIT_ID)) return newDamage;
  val chestItem = player.getItemInSlot(chest as IEntityEquipmentSlot);
  if (isNull(chestItem)) return newDamage;
  val chestNative = (player.native as EntityPlayer).getItemStackFromSlot(EntityEquipmentSlot.CHEST);
  if (!chestNative.isItemEqual(stack.native as ItemStack)) return newDamage;

  // Unblockable damage bypasses protection entirely
  if (source.damageUnblockable) {
    return newDamage;
  }

  // Damage absorption: IC2's 20000 EU per damage point
  val perPoint = EU_DAMAGE_PER_POINT * RF_PER_EU / EU_COST_DIV;
  val cost = damage as int * perPoint;
  val energy = getStackEnergy(chestNative);

  if (energy >= cost) {
    extractStackEnergy(chestNative, cost);
    // Play discharge sound (server-side compatible)
    player.world.playSound('mekanism:etc.hydraulic', 'player', player.position.asPosition3f(), 0.8f, 1.0f);
    return 0.0f;
  }

  // Partial protection when energy is insufficient: absorb what the bar
  // covers (float math — int division here would absorb 0 and still drain all).
  if (energy > 0) {
    var absorbPts = energy as float / perPoint as float;
    if (absorbPts > damage) {
      absorbPts = damage;
    }
    val absorbedRF = (absorbPts * perPoint as float) as int;
    extractStackEnergy(chestNative, absorbedRF);
    var out = newDamage - absorbPts;
    if (out < 0.0f) {
      out = 0.0f;
    }
    return out;
  }

  return newDamage;
};

quantum_power_armor.register();

// ===========================================================================
// TOOL TRAIT
// ===========================================================================
val quantum_power = TraitBuilder.create('quantum_power');
quantum_power.color = QUANTUM_COLOR;
quantum_power.localizedName = game.localize('e2ee.tconstruct.trait.quantum_power.name');
quantum_power.localizedDescription = game.localize('e2ee.tconstruct.trait.quantum_power.description');

// — Mining: consecutive same-block speed boost —
// Each break at the same position increments counter; getMiningSpeed reads it and adds to speed.
quantum_power.afterBlockBreak = function (trait, tool, world, state, pos, livingBase, flag) {
  if (toolTraitDisabled(tool, TOOL_TRAIT_ID)) return;
  if (world.remote) return;
  val posStr = pos.x ~ ',' ~ pos.y ~ ',' ~ pos.z;
  val tag = tool.tag;
  if (isNull(tag)) return;

  val lastPos = isNull(tag.quantum_mine_pos) ? '' : tag.quantum_mine_pos as string;
  val count   = isNull(tag.quantum_mine_count) ? 0 : tag.quantum_mine_count as int;

  if (lastPos == posStr) {
    tool.mutable().updateTag({ quantum_mine_pos: posStr, quantum_mine_count: count + 2 });
  }
  else {
    tool.mutable().updateTag({ quantum_mine_pos: posStr, quantum_mine_count: 2 });
  }
};

quantum_power.getMiningSpeed = function (trait, tool, event) {
  if (toolTraitDisabled(tool, TOOL_TRAIT_ID)) return;
  val tag = tool.tag;
  if (isNull(tag)) return;

  val count = isNull(tag.quantum_mine_count) ? 0 : tag.quantum_mine_count as int;
  if (count <= 0) return;

  val curStr  = event.x ~ ',' ~ event.y ~ ',' ~ event.z;
  val lastPos = isNull(tag.quantum_mine_pos) ? '' : tag.quantum_mine_pos as string;
  if (curStr != lastPos) return;

  event.newSpeed = event.newSpeed + count as float;
};

// — Combat: consecutive same-target damage ramp —
// Each hit on the same entity adds +2 damage per stack level.
quantum_power.afterHit = function (trait, tool, attacker, target, damage, isCritical, extra) {
  if (toolTraitDisabled(tool, TOOL_TRAIT_ID)) return;
  if (attacker.world.remote) return;
  if (isNull(target)) return;
  val tag = tool.tag;
  if (isNull(tag)) return;

  val lastUuid = isNull(tag.quantum_hit_uuid) ? '' : tag.quantum_hit_uuid as string;
  val count    = isNull(tag.quantum_hit_count) ? 0 : tag.quantum_hit_count as int;

  if (target.uuid == lastUuid) {
    tool.mutable().updateTag({ quantum_hit_uuid: target.uuid, quantum_hit_count: count + 1 });
  }
  else {
    tool.mutable().updateTag({ quantum_hit_uuid: target.uuid, quantum_hit_count: 1 });
  }
};

quantum_power.calcDamage = function (trait, tool, attacker, target, originalDamage, newDamage, isCritical) {
  if (toolTraitDisabled(tool, TOOL_TRAIT_ID)) return newDamage;
  if (attacker.world.remote) return newDamage;
  val tag = tool.tag;
  if (isNull(tag)) return newDamage;
  if (isNull(target)) return newDamage;

  val lastUuid = isNull(tag.quantum_hit_uuid) ? '' : tag.quantum_hit_uuid as string;
  val count    = isNull(tag.quantum_hit_count) ? 0 : tag.quantum_hit_count as int;

  if (count > 0 && target.uuid == lastUuid) {
    return newDamage + (count * 2) as float;
  }
  return newDamage;
};

quantum_power.register();

// ===========================================================================
// MATERIAL
// ===========================================================================
val quantum = ExtendedMaterialBuilder.create('quantum');
quantum.color = QUANTUM_COLOR;
quantum.craftable = false;
quantum.castable = true;
quantum.liquid = <liquid:quantum>;
quantum.representativeItem = <item:requious:quantron>;
quantum.localizedName = game.localize('e2ee.tconstruct.material.quantum.name');

quantum.addCoreMaterialStats(35.0, 18.0);
quantum.addPlatesMaterialStats(1.5, 22.0, 4.0);
quantum.addTrimMaterialStats(12.0);
quantum.addHeadMaterialStats(1800, 8.0, 9.0, 3);
quantum.addHandleMaterialStats(1.2, 100);
quantum.addExtraMaterialStats(150);
quantum.addBowMaterialStats(1.5, 1.5, 5.0);

// Traits assignetd to materials in config/tweakersconstruct.cfg

quantum.register();
