#modloaded randomthings
#loader mixin

/*

Quantum Things registers its default [Golden Chicken] recipe (oreGold -> 3x
[Gold Ingot]) in RandomThings.init, which runs after CraftTweaker scripts, so it
re-adds the recipe after GoldenChicken.removeAll(). Disable the defaults to let
the pack script define the only recipe.

*/
#mixin { targets: 'lumien.randomthings.recipes.goldenchicken.GoldenChickenRecipeHandler' }
zenClass GoldenChickenRecipeHandlerMixin {
  #mixin Static
  #mixin Overwrite
  function registerDefaults() as void {
    // NO-OP
  }
}
