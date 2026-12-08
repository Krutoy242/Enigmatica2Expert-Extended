#modloaded tcomplement

// Tinkers Complement Melter Destablized Redstone Removal
mods.tcomplement.Overrides.removeRecipe(<liquid:redstone>);

// Match the High Oven's double ore yield for Osmium added by the pack.
mods.tcomplement.highoven.HighOven.addMeltingOverride(<liquid:osmium> * 288, <mekanism:oreblock>);
