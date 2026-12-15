#modloaded quark laggoggles
#loader mixin
#sideonly client

import native.com.github.terminatornl.laggoggles.tickcentral.RenderManagerAdapter;
import native.net.minecraft.client.renderer.entity.Render;
import native.net.minecraft.entity.Entity;
import native.vazkii.quark.world.client.render.ChainRenderer;

/*
 * LagGoggles' RenderManagerTransformer renames RenderManager.renderEntity
 * (func_188391_a) to laggoggles_trueRender and replaces func_188391_a with a
 * stub calling RenderManagerAdapter.redirectRenderEntity, stripping the
 * Render.doRender call that QuarkRotN r1.6-194's chainlinkage.RenderManagerMixin
 * (@WrapOperation in MixinExtras postApply) targets.
 *
 * 1. Overwrite func_188391_a (Phase 1 merge, priority: 500 < RenderLib's 1000 so
 *    RenderLib's renderEntity_getEntityRenderObject @Redirect prepares without
 *    InvalidInjectionException) to keep LagGoggles' redirect and provide a
 *    never-taken Render.doRender call so Quark's @WrapOperation satisfies (1/1).
 * 2. Redirect Render.doRender in laggoggles_trueRender so chained entities
 *    still render chains.
 */
#mixin { targets: 'net.minecraft.client.renderer.entity.RenderManager', priority: 500 }
zenClass MixinRenderManagerQuarkCompat {
  #mixin Overwrite
  function func_188391_a(
    entity as Entity,
    x as double,
    y as double,
    z as double,
    yaw as float,
    partialTicks as float,
    debugOutlines as bool
  ) as void {
    RenderManagerAdapter.redirectRenderEntity(this0, entity, x, y, z, yaw, partialTicks, debugOutlines);
    if (isNull(this0)) {
      val dummy as Render = this0.getEntityRenderObject(entity);
      dummy.doRender(entity, x, y, z, yaw, partialTicks);
    }
  }

  #mixin Redirect
  #{
  #  method: 'laggoggles_trueRender(Lnet/minecraft/entity/Entity;DDDFFZ)V',
  #  at: {
  #    value: 'INVOKE',
  #    target: 'Lnet/minecraft/client/renderer/entity/Render;func_76986_a(Lnet/minecraft/entity/Entity;DDDFF)V'
  #  }
  #}
  function renderQuarkChain(
    render as Render,
    entity as Entity,
    x as double,
    y as double,
    z as double,
    yaw as float,
    partialTicks as float
  ) as void {
    render.doRender(entity, x, y, z, yaw, partialTicks);
    ChainRenderer.renderChain(render, x, y, z, entity, partialTicks);
  }
}
