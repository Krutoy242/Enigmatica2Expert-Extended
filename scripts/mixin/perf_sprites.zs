#loader mixin
#modloaded loliasm tconstruct tconevo extrautils2
#sideonly client

import native.java.util.Collections;
import native.java.util.Map;
import native.net.minecraft.client.renderer.texture.TextureAtlasSprite;
import native.net.minecraft.client.resources.IResourceManager;
import native.slimeknights.tconstruct.library.client.texture.AbstractColoredTexture;
import native.xyz.phanta.tconevo.client.render.texture.EdgeFindingTexture;
import native.com.rwtema.extrautils2.modcompat.XUTConTextureBase;
import mixin.CallbackInfo;

// Clear CPU-side mipmapped int[][] frame buffers left alive on static custom
// TCon/TConEvo/TF/XU2 sprites that LoliASM's FramesTextureData skips (~124 MB).
#mixin { targets: 'net.minecraft.client.renderer.texture.TextureMap' }
zenClass MixinTextureMapCustomSpriteEvict {
  #mixin Shadow
  #mixin Final
  var field_94252_e as Map;

  #mixin Inject
  #{
  #  method: 'func_110571_b(Lnet/minecraft/client/resources/IResourceManager;)V',
  #  at: { value: 'TAIL' }
  #}
  function clearCustomStaticSprites(rm as IResourceManager, ci as CallbackInfo) as void {
    var cleared as int = 0;
    for sprite in this0.field_94252_e.values {
      val s = sprite as TextureAtlasSprite;
      if (!s.hasAnimationMetadata()) {
        if (
          s instanceof AbstractColoredTexture
          || s instanceof EdgeFindingTexture
          || s instanceof XUTConTextureBase
        ) {
          s.setFramesTextureData(Collections.emptyList());
          cleared += 1;
        }
      }
    }
    print('[perf_sprites] Cleared framesTextureData on ' ~ cleared ~ ' static custom sprites.');
  }
}
