#modloaded zentoolforge tconevo
#priority 5
#reloadable

// ######################################################################
//
//  Random modifier engine for mob gear (TCon / Construct's Armory / TconEvo)
//
//  Everything here is driven by native introspection — no hard-coded
//  per-modifier slot/level/energy lists. Pipeline (see generateModifiers):
//    1. Build the per-piece pool of *actually applicable* modifiers via the
//       native IModifier.canApply (honours slot, category, compatibility).   [#1]
//    2. Spend a difficulty-scaled "points" budget on that pool, Warhammer
//       army-building style (cheap spam vs few god-tier).                     [#5]
//    3. Apply each pick with a random number of extra levels.                [#2]
//    4. Fill backpack/belt inventories with difficulty-scaled loot.          [#4]
//    5. Level up Draconic-Evolution upgrades on DE-material gear.            [#7]
//    6. Inject Forge/EU energy into anything that became chargeable.         [#6]
//  No modifiers at difficulty 0.0; loads (>=MIN_AT_FULL) at 1.0.            [#3]
//
// ######################################################################

import crafttweaker.item.IItemStack;
import crafttweaker.world.IWorld;
import crafttweaker.util.Math.max;
import crafttweaker.util.Math.min;

import native.net.minecraft.item.ItemStack;
import native.net.minecraft.enchantment.Enchantment;
import native.net.minecraft.nbt.NBTTagList;
import native.net.minecraft.nbt.NBTTagCompound;
import native.net.minecraftforge.items.ItemStackHandler;
import native.slimeknights.tconstruct.library.TinkerRegistry;
import native.c4.conarm.lib.ArmoryRegistry;
import native.slimeknights.tconstruct.library.modifiers.IModifier;
import native.slimeknights.tconstruct.library.modifiers.ModifierNBT;
import native.slimeknights.tconstruct.library.traits.ITrait;
import native.slimeknights.tconstruct.library.utils.TagUtil;
import native.slimeknights.tconstruct.library.utils.TinkerUtil;
import native.slimeknights.tconstruct.library.utils.ToolHelper;
import native.xyz.phanta.tconevo.util.ToolUtils;
import native.xyz.phanta.tconevo.capability.PowerWrapper;
import native.xyz.phanta.tconevo.capability.AstralAttunable;
import native.xyz.phanta.tconevo.init.TconEvoCaps;
import native.xyz.phanta.tconevo.integration.astralsorcery.AstralConstellation;
import native.xyz.phanta.tconevo.trait.base.IncrementalModifier;
import native.xyz.phanta.tconevo.trait.draconicevolution.DraconicTieredModifier;

// -------------------------------
// Tuning
// -------------------------------
static MAX_MODS          as int    = 12;   // hard cap on number of distinct modifiers
static MIN_AT_FULL       as int    = 6;    // guaranteed modifier count at difficulty 1.0       [#3]
static FILTER_BUDGET     as int    = 64;   // free modifiers granted on the scratch copy while filtering
static MAX_EXTRA_LEVELS  as int    = 50;   // extra applications a leveled modifier may gain     [#2]
static BUDGET_POW        as double = 8.0;  // budget = topCost * difficulty^BUDGET_POW
static UNLOCK_POW        as double = 1.2;  // modifier eligible when difficulty >= (cost/topCost)^(1/UNLOCK_POW)
static MIN_ENERGY_FRAC   as double = 0.1;  // always charge >=10% so the energy bar is visible    [#6]

// -------------------------------
// Random helpers
// -------------------------------
function rndCube(w as IWorld) as double { val a as double = w.random.nextDouble(); return a * a * a; }

// Difficulty-weighted index into an ordered (common -> rare) list of length `len`.
function weightedIndex(len as int, difficulty as double, w as IWorld) as int {
  if (len <= 1) return 0;
  val chance = w.random.nextDouble();
  val b = pow(chance, 4.0 * pow(1.05 - difficulty, 2.0));
  return min(0.9999, max(0.0, b)) * len;
}

// -------------------------------
// Points model  [#5]
// -------------------------------
static topCostCache as int = -1;
function getTopCost() as int {
  if (topCostCache > 0) return topCostCache;
  var top = scripts.equipment.equipData.DEFAULT_MOD_POINTS;
  for k, v in scripts.equipment.equipData.modifierPoints {
    val vi = v as int;
    if (vi > top) top = vi;
  }
  topCostCache = top;
  return top;
}
function cost(mod as IModifier) as int { return scripts.equipment.equipData.getModifierPoints(mod.getIdentifier()); }

// Lowest difficulty at which a modifier of the given cost may appear.
function unlockDifficulty(c as int) as double {
  val ratio = c as double / getTopCost();
  return pow(min(1.0, max(0.0, ratio)), 1.0 / UNLOCK_POW);
}

// -------------------------------
// Native applicability filter  [#1]
// -------------------------------
// True only if `mod` is compatible with every trait, base modifier and
// enchantment already on the piece. Replicates IModifier.canApply's
// compatibility checks using only boolean calls, so we never trip its
// TinkerGuiException throw path.
// Armor modifiers live in ArmoryRegistry, tool modifiers in TinkerRegistry.
function lookupModifier(id as string, isArmor as bool) as IModifier {
  val primary = isArmor ? ArmoryRegistry.getArmorModifier(id) : TinkerRegistry.getModifier(id);
  if (!isNull(primary)) return primary;
  return isArmor ? TinkerRegistry.getModifier(id) : ArmoryRegistry.getArmorModifier(id);
}

function modCompatible(root as NBTTagCompound, mod as IModifier, isArmor as bool) as bool {
  if (isNull(root)) return true;
  // Already granted by the material — Tinkers would refuse to apply it a second
  // time ("max level reached" / "only once"), so it is not a valid pick either.
  val id = mod.getIdentifier();
  if (TinkerUtil.hasModifier(root, id)
    || TinkerUtil.getIndexInList(TagUtil.getModifiersTagList(root), id) >= 0) {
    return false;
  }
  val traits = TagUtil.getTraitsTagList(root);
  for i in 0 .. traits.tagCount() {
    val t as ITrait = TinkerRegistry.getTrait(traits.getStringTagAt(i));
    if (!isNull(t) && (!mod.canApplyTogether(t) || !t.canApplyTogether(mod))) return false;
  }
  val mods = TagUtil.getBaseModifiersTagList(root);
  for i in 0 .. mods.tagCount() {
    val m as IModifier = lookupModifier(mods.getStringTagAt(i), isArmor);
    if (!isNull(m) && (!mod.canApplyTogether(m) || !m.canApplyTogether(mod))) return false;
  }
  // Enchantments baked in by material traits (e.g. sponge's `squeaky` grants
  // Silk Touch) — canApply throws on these, so they must be filtered here.
  val ench = root.getTagList('ench', 10);
  for i in 0 .. ench.tagCount() {
    val e = Enchantment.getEnchantmentByID(ench.getCompoundTagAt(i).getShort('id') as int);
    if (!isNull(e) && !mod.canApplyTogether(e)) return false;
  }
  return true;
}

// canApply is relatively expensive and runs on every spawned mob, so the
// slot/category/custom verdict is cached per item definition. Everything the
// material contributed is stripped from the scratch piece first, which both
// makes the cached verdict material-independent and keeps canApply off all of
// its TinkerGuiException paths (incompatible trait/modifier/enchantment, "max
// level reached", "can only be applied once"). ZenScript has no try-catch, so a
// single leftover would abort the whole spawn handler. The (cheap)
// material-specific compatibility is re-applied per piece in modCompatible.
static slotPoolCache as IModifier[][string] = {} as IModifier[][string];

function buildSlotPool(item as IItemStack, isArmor as bool) as IModifier[] {
  val scratch = (item as ItemStack).copy();
  val sroot = scratch.tagCompound;
  if (!isNull(sroot)) {
    TagUtil.setTraitsTagList(sroot, NBTTagList());        // material traits
    TagUtil.setModifiersTagList(sroot, NBTTagList());     // ... their level data
    TagUtil.setBaseModifiersTagList(sroot, NBTTagList()); // ... modifiers granted on build
    sroot.removeTag('ench');                              // ... enchantments they baked in
    scratch.setTagCompound(sroot);
  }
  ToolUtils.getAndSetModifierCount(scratch, FILTER_BUDGET); // never starve the free-modifier check
  val pool = isArmor ? scripts.equipment.utils_tcon.allArmorMods : scripts.equipment.utils_tcon.allToolMods;
  var out = [] as IModifier[];
  for mod in pool {
    if (mod.canApply(scratch, scratch)) out += mod;
  }
  return out;
}

// Pool of modifiers the native game would actually allow on this exact piece.
function applicablePool(item as IItemStack, isArmor as bool) as IModifier[] {
  val defId = item.definition.id;
  var slotPool = slotPoolCache[defId];
  if (isNull(slotPool)) {
    slotPool = buildSlotPool(item, isArmor);
    slotPoolCache[defId] = slotPool;
  }
  // material-specific trait/modifier compatibility, evaluated per actual piece
  val root = (item as ItemStack).tagCompound;
  var out = [] as IModifier[];
  for mod in slotPool {
    if (modCompatible(root, mod, isArmor)) out += mod;
  }
  return out;
}

// Reverse-direction check: after tentatively applying a candidate to a copy,
// ensure no already-present trait or modifier rejects an enchantment the
// candidate baked into `ench` (e.g. Silk Touch / Fortune from attunements).
function enchCompatibleWithExisting(baseRoot as NBTTagCompound, probeRoot as NBTTagCompound, isArmor as bool) as bool {
  if (isNull(baseRoot) || isNull(probeRoot)) return true;
  val ench = probeRoot.getTagList('ench', 10);
  if (ench.tagCount() == 0) return true;
  val baseEnch = baseRoot.getTagList('ench', 10);
  val traits = TagUtil.getTraitsTagList(baseRoot);
  val mods = TagUtil.getBaseModifiersTagList(baseRoot);
  for i in 0 .. ench.tagCount() {
    val eid = ench.getCompoundTagAt(i).getShort('id') as int;
    // only newly baked enchantments are the candidate's responsibility
    var existed = false;
    for bi in 0 .. baseEnch.tagCount() {
      if ((baseEnch.getCompoundTagAt(bi).getShort('id') as int) == eid) existed = true;
    }
    if (existed) continue;
    val e = Enchantment.getEnchantmentByID(eid);
    if (isNull(e)) continue;
    for bi in 0 .. baseEnch.tagCount() {
      val be = Enchantment.getEnchantmentByID(baseEnch.getCompoundTagAt(bi).getShort('id') as int);
      if (!isNull(be) && (!be.isCompatibleWith(e) || !e.isCompatibleWith(be))) return false;
    }
    for ti in 0 .. traits.tagCount() {
      val t as ITrait = TinkerRegistry.getTrait(traits.getStringTagAt(ti));
      if (!isNull(t) && !t.canApplyTogether(e)) return false;
    }
    for mi in 0 .. mods.tagCount() {
      val m as IModifier = lookupModifier(mods.getStringTagAt(mi), isArmor);
      if (!isNull(m) && !m.canApplyTogether(e)) return false;
    }
  }
  return true;
}

// -------------------------------
// Budget-based selection  [#5][#3]
// -------------------------------
// Selection and application are interleaved: after every applied modifier the
// remaining candidates are re-checked natively against the mutated piece, so
// two mutually exclusive modifiers can never be picked in the same pass.
function eligibleCandidates(candidates as IModifier[], difficulty as double) as IModifier[] {
  var eligible = [] as IModifier[];
  for m in candidates {
    if (difficulty + 0.0001 >= unlockDifficulty(cost(m))) eligible += m;
  }
  return eligible;
}

function refilterEligible(eligible as IModifier[], picked as IModifier, root as NBTTagCompound, isArmor as bool) as IModifier[] {
  var next = [] as IModifier[];
  val pickedId = picked.getIdentifier();
  for m in eligible {
    if (m.getIdentifier() == pickedId) continue;
    if (modCompatible(root, m, isArmor)) next += m;
  }
  return next;
}

// Trial-apply one pick on a copy; returns the modified copy or null if the
// piece could not take it (no free modifier slot, unchanged, or the reverse
// enchantment check rejects it).
function trialModifier(st as IItemStack, mod as IModifier, extra as int, isArmor as bool) as IItemStack {
  val baseRoot = (st as ItemStack).tagCompound;
  val trial = applyLeveled((st as ItemStack).copy(), mod, extra);
  val trialRoot = (trial as ItemStack).tagCompound;
  if (!TinkerUtil.hasModifier(trialRoot, mod.getIdentifier())) return null;
  if (!enchCompatibleWithExisting(baseRoot, trialRoot, isArmor)) return null;
  return trial;
}

// Apply `mod` once, then up to `extra` more times on scratch copies. Stops
// early when an application stops changing the modifier's data (single-use /
// maxed level) or when it pushes a MultiAspect progress counter past its
// native max — the last probe is discarded so `item` is never polluted.
function applyLeveled(item as IItemStack, mod as IModifier, extra as int) as IItemStack {
  // rebuild throws "Not enough Modifiers" when free < 0; never start a probe
  // without a slot available
  if (ToolHelper.getFreeModifiers(item as ItemStack) <= 0) return item;
  val id = mod.getIdentifier();
  var st = scripts.equipment.utils_tcon.addSingleModifier(item, id);
  if (extra <= 0) return st;
  var prev = modTagSig(st, id);
  var k = 0;
  while k < extra {
    if (ToolHelper.getFreeModifiers(st as ItemStack) <= 0) break;
    val probe = (st as ItemStack).copy();
    val next = scripts.equipment.utils_tcon.addSingleModifier(probe, id);
    val sig = modTagSig(next, id);
    if (sig == prev) break;
    if (!modifierProgressOk(next, mod)) break;
    st = next;
    prev = sig;
    k += 1;
  }
  return st;
}

// Reject a probe application that exceeds a native cap: MultiAspect counters
// have no level cap in updateNBT (only canApply enforces it), and
// IncrementalModifier levels must stay within getLevelMaximum().
function modifierProgressOk(after as IItemStack, mod as IModifier) as bool {
  var id = mod.getIdentifier();
  if (mod instanceof IncrementalModifier) {
    val inc = mod as IncrementalModifier;
    val maxLvl = inc.getLevelMaximum();
    id = inc.getBaseIdentifier();
    val incTag = TinkerUtil.getModifierTag(after as ItemStack, id);
    if (!isNull(incTag) && maxLvl > 0) {
      val lvlData = ModifierNBT.readTag(incTag);
      if (!isNull(lvlData) && lvlData.level > maxLvl) return false;
    }
  }
  val tagAfter = TinkerUtil.getModifierTag(after as ItemStack, id);
  if (isNull(tagAfter)) return true;
  val data = ModifierNBT.readInteger(tagAfter);
  if (isNull(data)) return true;
  return data.max <= 0 || data.current <= data.max;
}

// Interleaved budgeted selection + leveled application.
function applySelectedModifiers(item as IItemStack, candidates as IModifier[], isArmor as bool, difficulty as double, w as IWorld) as IItemStack {
  var st = item;
  if (difficulty <= 0.0 || candidates.length == 0) return st; // no modifiers at 0 difficulty [#3]

  var eligible = eligibleCandidates(candidates, difficulty);
  if (eligible.length == 0) return st;

  var budget = pow(difficulty, BUDGET_POW) * getTopCost();
  var applied = 0;

  // spend the budget on affordable, still-compatible modifiers
  var guard = 0;
  while applied < MAX_MODS && guard < 400 {
    guard += 1;
    var affordable = [] as IModifier[];
    for m in eligible {
      if (cost(m) as double <= budget) affordable += m;
    }
    if (affordable.length == 0) break;
    val pick = affordable[(w.random.nextDouble() * affordable.length) as int];
    val baseRoot = (st as ItemStack).tagCompound;
    val trial = trialModifier(st, pick, rollExtraLevels(difficulty, w), isArmor);
    if (isNull(trial)) {
      eligible = refilterEligible(eligible, pick, baseRoot, isArmor);
    }
    else {
      st = trial;
      budget -= cost(pick) as double;
      applied += 1;
      eligible = refilterEligible(eligible, pick, (st as ItemStack).tagCompound, isArmor);
    }
  }

  // floor: guarantee a minimum headcount at high difficulty (cheapest first)
  val minMods = ((difficulty * MIN_AT_FULL) + 0.5) as int;
  guard = 0;
  while applied < minMods && guard < 400 {
    guard += 1;
    var best as IModifier = null;
    var bestCost = 0;
    for m in eligible {
      val c = cost(m);
      if (isNull(best) || c < bestCost) { best = m; bestCost = c; }
    }
    if (isNull(best)) break;
    val baseRoot = (st as ItemStack).tagCompound;
    val trial = trialModifier(st, best, rollExtraLevels(difficulty, w), isArmor);
    if (isNull(trial)) {
      eligible = refilterEligible(eligible, best, baseRoot, isArmor);
    }
    else {
      st = trial;
      applied += 1;
      eligible = refilterEligible(eligible, best, (st as ItemStack).tagCompound, isArmor);
    }
  }
  return st;
}

// -------------------------------
// Leveled application  [#2]
// -------------------------------
function modTagSig(item as IItemStack, id as string) as string {
  val tag = TinkerUtil.getModifierTag(item as ItemStack, id);
  return isNull(tag) ? '' : tag.toString();
}

function rollExtraLevels(difficulty as double, w as IWorld) as int {
  return rndCube(w) * difficulty * MAX_EXTRA_LEVELS + 0.0;
}

// -------------------------------
// Inventory loot  [#4]
// -------------------------------
function randomFrom(loot as IItemStack[], difficulty as double, w as IWorld) as IItemStack {
  if (loot.length == 0) return null;
  val base = loot[weightedIndex(loot.length, difficulty, w)];
  if (isNull(base)) return null;
  val cnt = 1 + (w.random.nextDouble() * difficulty * 8.0);
  return base * min(cnt, base.maxStackSize);
}

function fillHandler(modTag as NBTTagCompound, key as string, size as int, loot as IItemStack[], difficulty as double, w as IWorld) as void {
  val handler = ItemStackHandler(size);
  if (modTag.hasKey(key)) {
    val existing = modTag.getCompoundTag(key);
    if (!isNull(existing) && existing.hasKey('Size')) handler.deserializeNBT(existing);
  }
  // fill a difficulty-scaled fraction of distinct slots (~25-85% at full difficulty)
  val fillCount = min(size, 1 + ((0.25 + 0.6 * w.random.nextDouble()) * difficulty * size));
  for slot in 0 .. fillCount {
    val drop = randomFrom(loot, difficulty, w);
    if (!isNull(drop)) handler.setStackInSlot(slot, drop as ItemStack);
  }
  modTag.setTag(key, handler.serializeNBT());
}

// Detect any accessory-inventory modifier on the piece by its storage key and
// populate it: travel_sack -> "knapsack" (27 items), travel_belt -> "hotbar"
// (9 items), potion_belt -> "potions" (7 potions).
function fillInventories(item as IItemStack, difficulty as double, w as IWorld) as IItemStack {
  if (difficulty <= 0.0) return item;
  val native = item as ItemStack;
  val root = native.tagCompound;
  if (isNull(root)) return item;
  val items = scripts.equipment.equipData.inventoryLoot;
  val potions = scripts.equipment.equipData.potionLoot;
  val list = TagUtil.getModifiersTagList(root);
  var changed = false;
  for i in 0 .. list.tagCount() {
    val modTag = list.getCompoundTagAt(i);
    if (modTag.hasKey('knapsack')) { fillHandler(modTag, 'knapsack', 27, items, difficulty, w);  changed = true; }
    if (modTag.hasKey('hotbar'))   { fillHandler(modTag, 'hotbar', 9, items, difficulty, w);     changed = true; }
    if (modTag.hasKey('potions'))  { fillHandler(modTag, 'potions', 7, potions, difficulty, w);  changed = true; }
    list.set(i, modTag);
  }
  if (!changed) return item;
  TagUtil.setModifiersTagList(root, list);
  native.setTagCompound(root);
  return native;
}

// -------------------------------
// Draconic-Evolution upgrades  [#7]
// -------------------------------
// DE materials grant the `evolved` trait, which auto-adds every eligible DE
// upgrade at tier 0. Here we level those present upgrades up, scaled by
// difficulty and capped by the material's evolved tier.
function applyDraconicTiers(item as IItemStack, isArmor as bool, difficulty as double, w as IWorld) as IItemStack {
  if (difficulty <= 0.0) return item;
  val evolvedId = isArmor ? 'tconevo.evolved_armor' : 'tconevo.evolved';
  var st = item;
  // The `evolved` StackableTrait keeps its canonical id in the modifiers list
  // (the traits list holds the per-level id), so check via ToolUtils.hasModifier.
  if (!ToolUtils.hasModifier(st as ItemStack, evolvedId)) return st;
  // material's evolved tier caps how far its DE upgrades may be raised
  // (wyvern=1, draconic=2, chaotic=3); a DE upgrade sits at level = tier+1.
  val evolvedTier = max(1, ToolUtils.getTraitLevel(st as ItemStack, evolvedId));
  for mod in scripts.equipment.utils_tcon.allDraconicMods {
    val id = mod.getIdentifier();
    if (!ToolUtils.hasModifier(st as ItemStack, id)) continue; // only the ones the material granted (already tier 0)
    var bonus = (rndCube(w) * difficulty * (evolvedTier + 1)) as int;
    if (difficulty >= 0.999) bonus = evolvedTier; // full material tier at max difficulty
    bonus = min(evolvedTier, bonus);
    // each extra application raises the upgrade one tier (it is already at tier 0)
    for k in 0 .. bonus {
      st = scripts.equipment.utils_tcon.addSingleModifier(st, id);
    }
  }
  return st;
}

// -------------------------------
// Energy charge  [#6]
// -------------------------------
// Reconstruct the stack from NBT so TconEvo's energy capability re-attaches to
// the freshly-modified item, then inject a difficulty-scaled charge (>=10%).
function chargeEnergy(item as IItemStack, difficulty as double) as IItemStack {
  if (difficulty <= 0.0) return item;
  val nbt = NBTTagCompound();
  (item as ItemStack).writeToNBT(nbt);
  val fresh = ItemStack(nbt);
  if (!PowerWrapper.isPowered(fresh)) return item;
  val pw = PowerWrapper.wrap(fresh);
  if (isNull(pw)) return item;
  val maxE = pw.getEnergyMax();
  if (maxE <= 0) return item;
  val frac = max(MIN_ENERGY_FRAC, min(1.0, difficulty));
  pw.inject((maxE as double * frac) as int, true, true);
  return fresh;
}

// Headroom of leveling "bonus modifiers" granted before applying anything, so
// that the per-application tool rebuild (which throws when free<0) always has
// budget. Trimmed back to the real used-count afterwards by trimBudget().
static LEVEL_HEADROOM as int = 120;

// Trim the leveling bonus to exactly the modifiers used, so the finished piece
// keeps the genuine "free modifiers" count instead of the inflated headroom.
function trimBudget(item as IItemStack, isArmor as bool) as IItemStack {
  val root = (item as ItemStack).tagCompound;
  if (isNull(root)) return item;
  val used = TagUtil.getBaseModifiersUsed(root);
  // The trim rebuild re-spends one slot the UsedModifiers counter never saw,
  // so trimming to exactly `used` leaves zero-base-free materials (quantum,
  // base 0) one short and rebuild throws "Not enough Modifiers". Grant that
  // one back only when the genuine base budget is empty; every other piece
  // keeps byte-exact behaviour. (base = Stats.Free + used - LEVEL_HEADROOM.)
  val statsFree = root.getCompoundTag('Stats').getInteger('FreeModifiers');
  val extra = statsFree + used - LEVEL_HEADROOM <= 0 ? 1 : 0;
  return scripts.equipment.utils_tcon.setLevelingBonus(item, isArmor, max(1, used + extra), used + extra);
}

// -------------------------------
// Astral attunement  [#8]
// -------------------------------
// Native TconEvo attunement: a piece carrying the astral trait exposes the
// ASTRAL_ATTUNABLE capability; it attunes once (canAttune checks the
// AttunedConstellation tag) to a random constellation. Non-astral pieces have
// no capability and are left untouched.
function applyAstralAttunement(item as IItemStack, isArmor as bool, difficulty as double, w as IWorld) as IItemStack {
  if (difficulty <= 0.0) return item;
  val baseRoot = (item as ItemStack).tagCompound;
  val nbt = NBTTagCompound();
  (item as ItemStack).writeToNBT(nbt);
  val fresh = ItemStack(nbt);
  val att = fresh.getCapability(TconEvoCaps.ASTRAL_ATTUNABLE, null) as AstralAttunable;
  if (isNull(att) || !att.canAttune()) return item;
  val constellations = AstralConstellation.VALUES;
  if (constellations.length == 0) return item;
  att.attune(constellations[(w.random.nextDouble() * constellations.length) as int]);
  val freshRoot = (fresh as ItemStack).tagCompound;
  if (isNull(freshRoot) || !enchCompatibleWithExisting(baseRoot, freshRoot, isArmor)) return item;
  return fresh;
}

// -------------------------------
// Public entry point
// -------------------------------
function generateModifiers(item as IItemStack, isArmor as bool, difficulty as double, w as IWorld) as IItemStack {
  var st = item;

  // No power modifiers whatsoever at zero difficulty [#3]
  if (difficulty > 0.0) {
    // grant generous budget headroom so the incremental tool rebuilds never throw
    st = scripts.equipment.utils_tcon.applyLevelingBonus(st, isArmor, LEVEL_HEADROOM);

    // 8: native astral attunement (only pieces with the astral trait can)
    st = applyAstralAttunement(st, isArmor, difficulty, w);

    // 1+2: native-filtered pool, interleaved budgeted selection & leveled application
    val candidates = applicablePool(st, isArmor);
    st = applySelectedModifiers(st, candidates, isArmor, difficulty, w);

    // 4: fill backpack/belt accessories
    st = fillInventories(st, difficulty, w);

    // 7: level up Draconic-Evolution upgrades on DE-material gear
    st = applyDraconicTiers(st, isArmor, difficulty, w);
  }

  // seal so players must unseal to modify (always; while headroom still covers it)
  st = scripts.equipment.utils_tcon.addSingleModifier(st, 'tconevo.artifact');

  // trim the headroom back down to the real used count (only if we inflated it)
  if (difficulty > 0.0) st = trimBudget(st, isArmor);

  // 6: charge energy last (reconstructs the stack to attach the capability)
  st = chargeEnergy(st, difficulty);

  return st;
}

// -------------------------------
// Debug dump of every modifier with its effective points  [#5]
// -------------------------------
function dumpModifierPoints() as void {
  print('[modifierGen] ===== MODIFIER POINTS DUMP (default=' ~ scripts.equipment.equipData.DEFAULT_MOD_POINTS ~ ', top=' ~ getTopCost() ~ ') =====');
  for mod in scripts.equipment.utils_tcon.allToolMods {
    val id = mod.getIdentifier();
    val inc = mod instanceof IncrementalModifier ? ' maxLvl=' ~ (mod as IncrementalModifier).getLevelMaximum() : '';
    val dra = mod instanceof DraconicTieredModifier ? ' DRACONIC' : '';
    print('[modifierGen] TOOL  ' ~ cost(mod) ~ '  ' ~ id ~ ' (unlock>=' ~ unlockDifficulty(cost(mod)) ~ ')' ~ inc ~ dra);
  }
  for mod in scripts.equipment.utils_tcon.allArmorMods {
    val id = mod.getIdentifier();
    val dra = mod instanceof DraconicTieredModifier ? ' DRACONIC' : '';
    print('[modifierGen] ARMOR ' ~ cost(mod) ~ '  ' ~ id ~ ' (unlock>=' ~ unlockDifficulty(cost(mod)) ~ ')' ~ dra);
  }
  print('[modifierGen] ===== END DUMP =====');
}

// Compact human-readable summary of a generated piece (for /grant testing).
function describeItem(item as IItemStack) as string {
  val native = item as ItemStack;
  val root = native.tagCompound;
  if (isNull(root)) return 'no-nbt';
  var s = '';
  val mods = TagUtil.getModifiersTagList(root);
  for i in 0 .. mods.tagCount() {
    val mt = mods.getCompoundTagAt(i);
    val id = mt.getString('identifier');
    if (isNull(id) || id == '') continue;
    val lvl = mt.hasKey('level') ? mt.getInteger('level') : 0;
    val cur = mt.hasKey('current') ? mt.getInteger('current') : 0;
    var suff = '';
    if (lvl > 1) suff = '@' ~ lvl;
    if (cur > 0) suff = suff ~ '(x' ~ cur ~ ')';
    if (mt.hasKey('knapsack')) suff = suff ~ '[knapsack:' ~ mt.getCompoundTag('knapsack').getTagList('Items', 10).tagCount() ~ ']';
    if (mt.hasKey('hotbar')) suff = suff ~ '[hotbar:' ~ mt.getCompoundTag('hotbar').getTagList('Items', 10).tagCount() ~ ']';
    if (mt.hasKey('potions')) suff = suff ~ '[potions:' ~ mt.getCompoundTag('potions').getTagList('Items', 10).tagCount() ~ ']';
    s = s ~ id ~ suff ~ ', ';
  }
  s = s ~ '| free=' ~ ToolHelper.getFreeModifiers(native);
  val nbt = NBTTagCompound();
  native.writeToNBT(nbt);
  val fresh = ItemStack(nbt);
  if (PowerWrapper.isPowered(fresh)) {
    val pw = PowerWrapper.wrap(fresh);
    if (!isNull(pw)) s = s ~ ' | energy=' ~ pw.getEnergy() ~ '/' ~ pw.getEnergyMax();
  }
  return s;
}
