#modloaded danknull

// 4x coal blocks -> 4x panel cores, preserving the old 4-blockCoal cost per panel
craft.remake(<danknull:dank_null_panel_core> * 4, ['pretty',
  '  ©  ',
  '©   ©',
  '  ©  '], {
  '©': <ore:blockCoal>,
});

craft.remake(<danknull:dank_null_panel_0>, ['pretty',
  '□ © □',
  '© G ©',
  '□ © □'], {
  '□': <ore:dustRedstone>,
  '©': <danknull:dank_null_panel_core>,
  'G': <minecraft:stained_glass_pane:14>,
});
craft.remake(<danknull:dank_null_panel_1>, ['pretty',
  '□ © □',
  '© G ©',
  '□ © □'], {
  '□': <ore:plateLapis>,
  '©': <danknull:dank_null_panel_core>,
  'G': <minecraft:stained_glass_pane:11>,
});
craft.remake(<danknull:dank_null_panel_2>, ['pretty',
  '□ © □',
  '© I ©',
  '□ © □'], {
  '□': <ore:plateDenseIron>,
  '©': <danknull:dank_null_panel_core>,
  'I': <ic2:te:112>,
});
craft.remake(<danknull:dank_null_panel_3>, ['pretty',
  '□ © □',
  '© B ©',
  '□ © □'], {
  '□': <ore:plateDenseGold>,
  '©': <danknull:dank_null_panel_core>,
  'B': <ic2:te:113>,
});
craft.remake(<danknull:dank_null_panel_4>, ['pretty',
  '* © *',
  '© S ©',
  '* © *'], {
  '*': <actuallyadditions:block_crystal:2>,
  '©': <danknull:dank_null_panel_core>,
  'S': <ic2:te:114>,
});
craft.remake(<danknull:dank_null_panel_5>, ['pretty',
  '* © *',
  '© I ©',
  '* © *'], {
  '*': <actuallyadditions:block_crystal:4>,
  '©': <danknull:dank_null_panel_core>,
  'I': <ic2:te:115>,
});

// [/dank/null/] from [Redstone /dank/null Panel]
craft.remake(<danknull:dank_null_0>, ['pretty',
  '  P  ',
  'P P P',
  '  P  '], {
  'P': <danknull:dank_null_panel_0>,
});

// [/dank/null Docking Station] from [Sky Stone Block][+2]
craft.remake(<danknull:danknull_dock>, ['pretty',
  'P ♥ P',
  '♥ ■ ♥',
  'P ♥ P'], {
  'P': <enderio:item_material:69>,
  '♥': <compactmachines3:redstonetunneltool>, // Redstone Tunnel
  '■': <appliedenergistics2:smooth_sky_stone_block>, // Sky Stone Block
});
