#loader mixin
#modloaded tconevo
#sideonly server

/*
  Prevent dedicated server crash on Cleanroom 0.6.13+ when loading EntityMagicMissile.
  The original methods call client-only classes (Minecraft, ParticleManager, Particle)
  without @SideOnly(Side.CLIENT), failing bytecode verification on dedicated server.
*/
#mixin { targets: 'xyz.phanta.tconevo.entity.EntityMagicMissile' }
zenClass MixinEntityMagicMissile {
  #mixin Overwrite
  function playFlightEffect() as void {
    // NO-OP on dedicated server
  }

  #mixin Overwrite
  function playHitEffect() as void {
    // NO-OP on dedicated server
  }
}
