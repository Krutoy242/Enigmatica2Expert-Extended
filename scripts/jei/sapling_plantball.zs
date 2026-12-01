/*
Client-only previews for saplings -> [Plantball].
The real recipe lives in scripts/do/sapling_plantball.zs and wins recipe lookup.

CraftTweaker runs on RegistryEvent.Register<IRecipe>, before Forestry's
ModuleArboriculture.doInit() fills tree templates, so the species list uses a
canonical TreeDefinition fallback merged with getGenomeTemplates() when present.
JEI-Bees keys forestry:sapling by primary species UID, so every tier preview
emits all 35 Forestry species; otherwise U and [+] only match the previewed one,
while JEI-Bees subtypes and the 35-entry item panel stay untouched.
Random Things enchantmentColor (packed 0xRRGGBB, enabled on Forestry items by
MixinItemGE) scales the glint brightness across the sappiness tiers.
*/
#modloaded forestry ic2 zenutils
#priority -200
#sideonly client
#reloadable

import crafttweaker.data.IData;
import crafttweaker.item.IIngredient;
import crafttweaker.item.IItemStack;
import native.forestry.api.arboriculture.TreeManager;

val NAMES  = ['Lowest', 'Lower', 'Low', 'Average', 'High', 'Higher', 'Highest'] as string[];
val VALUES = ['0.1', '0.2', '0.3', '0.4', '0.6', '0.8', '1.0'] as string[];
val COUNTS = [1, 1, 2, 3, 5, 8, 13] as int[];
// Vanilla glint blends with GL_SRC_COLOR+GL_ONE (squared color), so low tiers
// need perceptually spaced values above the visibility floor.
val COLORS = [
  0x285228,
  0x347030,
  0x469038,
  0x5EB43C,
  0x80D844,
  0xB4F058,
  0xF0FFA0,
] as int[];
val GENERIC_COLOR = 0x285228;
val SAP_UIDS = [
  'forestry.sappinessLowest',
  'forestry.sappinessLower',
  'forestry.sappinessLow',
  'forestry.sappinessAverage',
  'forestry.sappinessHigh',
  'forestry.sappinessHigher',
  'forestry.sappinessHighest',
] as string[];

val FALLBACK_SPECIES = [
  'forestry.treeOak',
  'forestry.treeDarkOak',
  'forestry.treeBirch',
  'forestry.treeLime',
  'forestry.treeWalnut',
  'forestry.treeChestnut',
  'forestry.treeCherry',
  'forestry.treeLemon',
  'forestry.treePlum',
  'forestry.treeMaple',
  'forestry.treeSpruce',
  'forestry.treeLarch',
  'forestry.treePine',
  'forestry.treeSequoia',
  'forestry.treeGigant',
  'forestry.treeJungle',
  'forestry.treeTeak',
  'forestry.treeIpe',
  'forestry.treeKapok',
  'forestry.treeEbony',
  'forestry.treeZebrawood',
  'forestry.treeMahogony',
  'forestry.treeAcaciaVanilla',
  'forestry.treeAcacia',
  'forestry.treePadauk',
  'forestry.treeBalsa',
  'forestry.treeCocobolo',
  'forestry.treeWenge',
  'forestry.treeBaobab',
  'forestry.treeMahoe',
  'forestry.treeWillow',
  'forestry.treeSipiri',
  'forestry.treePapaya',
  'forestry.treeDate',
  'forestry.treePoplar',
] as string[];

function loadSpecies(base as string[]) as string[] {
  var result = [] as string[];
  for uid in base {
    result += uid;
  }

  val root = TreeManager.treeRoot;
  if (!isNull(root)) {
    val templates = root.getGenomeTemplates();
    if (!isNull(templates)) {
      print('sapling_plantball: templates=' ~ templates.length ~ ' species=' ~ result.length);
      for uid in templates {
        val name = uid as string;
        if (!(result has name)) result += name;
      }
    }
  }
  return result;
}

val SPECIES = loadSpecies(FALLBACK_SPECIES);

function styleStack(item as IItemStack, colorRGB as int, lore as string) as IItemStack {
  val base = isNull(item.tag) ? {} as IData : item.tag;
  // matchTagExact must stay false: real tree saplings never carry the preview
  // genome/ench/Lore tags, yet they have to fill these ingredient slots.
  return item.withTag(base.deepUpdate(utils.shiningTag(colorRGB) + { display: { Lore: [lore] } }, mods.zenutils.DataUpdateOperation.MERGE), false);
}

function forestryStack(species as string, sappiness as string, colorRGB as int, lore as string) as IItemStack {
  val genome = {
    IsAnalyzed: 1 as byte,
    Genome: { Chromosomes: [
      { Slot: 0 as byte, UID0: species                 , UID1: species },
      { Slot: 1 as byte, UID0: 'forestry.heightAverage', UID1: 'forestry.heightAverage' },
      { Slot: 2 as byte, UID0: 'forestry.saplingsLower', UID1: 'forestry.saplingsLower' },
      { Slot: 3 as byte, UID0: 'forestry.fruitNone'    , UID1: 'forestry.fruitNone' },
      { Slot: 4 as byte, UID0: 'forestry.yieldLowest'  , UID1: 'forestry.yieldLowest' },
      { Slot: 5 as byte, UID0: sappiness               , UID1: sappiness },
      { Slot: 6 as byte, UID0: 'forestry.leavesNone'   , UID1: 'forestry.leavesNone' },
      { Slot: 7 as byte, UID0: 'forestry.maturationFaster', UID1: 'forestry.maturationFaster' },
      { Slot: 8 as byte, UID0: 'forestry.i1d'          , UID1: 'forestry.i1d' },
      { Slot: 9 as byte, UID0: 'forestry.fireproofFalse', UID1: 'forestry.fireproofFalse' },
    ] },
  } as IData;
  return styleStack(<forestry:sapling:0>.withTag(genome), colorRGB, lore);
}

function addPreview(name as string, count as int, ingredient as IIngredient) as void {
  recipes.addShaped(name, <ic2:crafting:20> * count, [
    [ingredient, ingredient, ingredient],
    [ingredient, null as IIngredient, ingredient],
    [ingredient, ingredient, ingredient],
  ] as IIngredient[][]);
}

function tierIngredient(species as string[], sappinessUID as string, colorRGB as int, lore as string) as IIngredient {
  var union as IIngredient = null;
  for uid in species {
    val stack = forestryStack(uid, sappinessUID, colorRGB, lore);
    union = isNull(union) ? stack as IIngredient : (union | stack);
  }
  return union;
}

for i in 0 .. 7 {
  val lore = '§7Sappiness §e' ~ NAMES[i] ~ ' (' ~ VALUES[i] ~ ')§7 -> §a' ~ COUNTS[i] ~ 'x Plantball';
  addPreview('jei_sapling_plantball_' ~ i, COUNTS[i], tierIngredient(SPECIES, SAP_UIDS[i], COLORS[i], lore));
}

val WILDCARD = 32767;
var generic as IIngredient = null;
for raw in <ore:treeSapling>.items {
  if (isNull(raw) || raw.definition.id.startsWith('forestry:')) continue;

  if ((raw.damage as int) == WILDCARD) {
    val candidates = raw.definition.subItems;
    if (isNull(candidates) || candidates.length == 0) {
      val styled = styleStack(raw, GENERIC_COLOR, '§7Non-Forestry sapling -> §a1x Plantball');
      generic = isNull(generic) ? styled as IIngredient : (generic | styled);
      continue;
    }
    for candidate in candidates {
      val styled = styleStack(candidate, GENERIC_COLOR, '§7Non-Forestry sapling -> §a1x Plantball');
      generic = isNull(generic) ? styled as IIngredient : (generic | styled);
    }
  } else {
    val styled = styleStack(raw, GENERIC_COLOR, '§7Non-Forestry sapling -> §a1x Plantball');
    generic = isNull(generic) ? styled as IIngredient : (generic | styled);
  }
}
if (!isNull(generic)) addPreview('jei_sapling_plantball_generic', 1, generic);
