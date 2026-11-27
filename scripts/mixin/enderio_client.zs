#modloaded enderio jei
#loader mixin
#sideonly client

import native.crazypants.enderio.base.integration.jei.energy.EnergyIngredient;
import native.java.lang.Class;
import native.mezz.jei.api.ingredients.IIngredients;

/*
Stop JEI Solar Panel category from multiplying displayed RF/t by `machines.globalPowerMultiplier` (100x).
`EnergyIngredient` defaults `powerMultAdjusted` to `true`, whereas `TileSolarPanel` and item tooltips
use the unmultiplied values from `enderiomachines.cfg`.
*/
#mixin { targets: 'crazypants.enderio.machines.integration.jei.SolarPanelRecipeCategory$SolarPanelRecipeWrapper' }
zenClass MixinSolarPanelRecipeWrapper {
  #mixin Redirect
  #{
  #  method: 'getIngredients(Lmezz/jei/api/ingredients/IIngredients;)V',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lmezz/jei/api/ingredients/IIngredients;setOutputs(Ljava/lang/Class;Ljava/util/List;)V'
  #  }
  #}
  function disablePowerMultAdjusted(ingredients as IIngredients, ingredientType as Class, outputs as [EnergyIngredient]) as void {
    for output in outputs {
      output.setPowerMultAdjusted(false);
    }
    ingredients.setOutputs(ingredientType, outputs);
  }
}
