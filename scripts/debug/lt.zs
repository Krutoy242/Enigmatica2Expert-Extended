#modloaded littletiles zenutils
#reloadable
#priority 10

import crafttweaker.item.IItemStack;
import crafttweaker.player.IPlayer;
import crafttweaker.util.Math;
import crafttweaker.world.IBlockPos;
import crafttweaker.world.IWorld;
import mods.zenutils.StringList;
import mods.zenutils.command.CommandUtils;
import mods.zenutils.command.IGetTabCompletion;
import mods.zenutils.command.ZenCommand;
import native.com.creativemd.littletiles.LittleTiles;
import native.com.creativemd.littletiles.common.item.ItemLittleBag;
import native.com.creativemd.littletiles.common.tile.math.box.LittleBox;
import native.com.creativemd.littletiles.common.tile.math.box.LittleTransformableBox;
import native.com.creativemd.littletiles.common.tile.math.box.slice.LittleSlice;
import native.com.creativemd.littletiles.common.tile.preview.LittlePreview;
import native.com.creativemd.littletiles.common.tile.preview.LittlePreviews;
import native.com.creativemd.littletiles.common.util.grid.LittleGridContext;
import native.com.creativemd.littletiles.common.util.ingredient.BlockIngredient;
import native.com.creativemd.littletiles.common.util.ingredient.BlockIngredientEntry;
import native.com.creativemd.littletiles.common.util.ingredient.ColorIngredient;
import native.com.creativemd.littletiles.common.util.ingredient.LittleIngredient;
import native.com.creativemd.littletiles.common.util.ingredient.LittleIngredients;
import native.com.creativemd.littletiles.common.util.place.Placement;
import native.com.creativemd.littletiles.common.util.place.PlacementHelper;
import native.com.creativemd.littletiles.common.util.place.PlacementMode;
import native.net.minecraft.item.ItemStack;
import native.net.minecraft.nbt.NBTTagCompound;
import native.net.minecraft.nbt.NBTTagIntArray;
import native.net.minecraft.util.math.BlockPos;

// ---------------------------------------------------------------------------
// Dev-only LittleTiles builder & <littletiles:container> dissolve helper.
// Uses native LittleTiles Java APIs directly (no CraftTweaker integration).
// Load order: #priority 10 so scripts/debug/_<model>.zs can import it safely.
// ---------------------------------------------------------------------------

function maxDensity() as int {
  return LittleTiles.CONFIG.general.maxAllowedDensity;
}

function dyePerChannelUnit() as double {
  return (ColorIngredient.dyeToBlockPercentage as double) * LittleTiles.CONFIG.general.dyeVolume;
}

function floorDiv(a as int, b as int) as int {
  val q = a / b;
  val r = a - q * b;
  return (r < 0) ? (q - 1) : q;
}

function colorAlpha(color as int) as int {
  val u = color < 0 ? ((color as long) + 4294967296L) : (color as long);
  return (u / 16777216L) as int;
}

function hexDigit(ch as string) as int {
  val digits = '0123456789abcdef';
  val idx = digits.indexOf(ch.toLowerCase());
  return idx >= 0 ? idx : 0;
}

function parseHexColor(raw as string) as int {
  var s = raw;
  if (s.startsWith('#')) s = s.substring(1);
  if (s.startsWith('0x') || s.startsWith('0X')) s = s.substring(2);
  if (s.length == 6) s = 'FF' + s;
  var acc = 0;
  for i in 0 .. s.length {
    acc = (acc * 16) + hexDigit(s.substring(i, i + 1));
  }
  return acc;
}

function isValidGrid(grid as int) as bool {
  return grid == 1 || grid == 2 || grid == 4 || grid == 8 || grid == 16 || grid == 32;
}

function makeFixedStructureTag(name as string) as NBTTagCompound {
  val st = NBTTagCompound();
  st.setString('id', 'fixed');
  st.setString('name', name);
  st.setTag('blocks', NBTTagIntArray([] as int[]));
  return st;
}

// Encode non-zero metadata in blockId as "modid:name:meta" (omit ":0" so meta-0 tiles merge cleanly).
function makeTileData(blockId as string, color as int, hasColor as bool) as NBTTagCompound {
  val td = NBTTagCompound();
  val normalizedId = blockId.endsWith(':0') ? blockId.substring(0, blockId.length - 2) : blockId;
  td.setString('block', normalizedId);
  // Omit opaque white (-1) so tiles match plain LittleTile and merge cleanly.
  if (hasColor && color != -1) {
    td.setInteger('color', color);
  }
  return td;
}

function createPreviews(grid as int, name as string) as LittlePreviews {
  val ctx = LittleGridContext.get(grid);
  return LittlePreviews(makeFixedStructureTag(name), ctx);
}

// Splits axis-aligned boxes along 1x1x1 block boundaries so combinePreviewBlocks()
// and per-block density checks never miss cross-block tiles.
function addBox(
  previews as LittlePreviews,
  minX as int, minY as int, minZ as int,
  maxX as int, maxY as int, maxZ as int,
  blockId as string,
  color as int,
  hasColor as bool
) as void {
  if (isNull(blockId) || blockId.length == 0 || minX >= maxX || minY >= maxY || minZ >= maxZ) return;
  val g = previews.getContext().size;
  val bx0 = floorDiv(minX, g);
  val by0 = floorDiv(minY, g);
  val bz0 = floorDiv(minZ, g);
  val bx1 = floorDiv(maxX - 1, g);
  val by1 = floorDiv(maxY - 1, g);
  val bz1 = floorDiv(maxZ - 1, g);
  for by in by0 .. (by1 + 1) {
    for bz in bz0 .. (bz1 + 1) {
      for bx in bx0 .. (bx1 + 1) {
        val x0 = Math.max(minX, bx * g);
        val y0 = Math.max(minY, by * g);
        val z0 = Math.max(minZ, bz * g);
        val x1 = Math.min(maxX, (bx + 1) * g);
        val y1 = Math.min(maxY, (by + 1) * g);
        val z1 = Math.min(maxZ, (bz + 1) * g);
        if (x0 < x1 && y0 < y1 && z0 < z1) {
          val box = LittleBox(x0, y0, z0, x1, y1, z1);
          previews.addWithoutCheckingPreview(LittlePreview(box, makeTileData(blockId, color, hasColor)));
        }
      }
    }
  }
}

function addVoxel(
  previews as LittlePreviews,
  x as int, y as int, z as int,
  blockId as string,
  color as int,
  hasColor as bool
) as void {
  addBox(previews, x, y, z, x + 1, y + 1, z + 1, blockId, color, hasColor);
}

// Adds a sloped/wedge LittleTransformableBox using one of the 12 LittleSlice orientations:
//   X_US_DN_RIGHT/LEFT, X_DS_UN_RIGHT/LEFT,
//   Y_ES_WN_RIGHT/LEFT, Y_WS_EN_RIGHT/LEFT,
//   Z_WU_ED_RIGHT/LEFT, Z_WD_EU_RIGHT/LEFT.
// NOTE: LittleTiles does NOT override getVolume() on LittleTransformableBox, so
// bag-dissolve (<littletiles:container>) counts its FULL AABB volume, not half.
function addSliceBox(
  previews as LittlePreviews,
  minX as int, minY as int, minZ as int,
  maxX as int, maxY as int, maxZ as int,
  slice as LittleSlice,
  blockId as string,
  color as int,
  hasColor as bool
) as void {
  if (isNull(blockId) || blockId.length == 0 || isNull(slice) || minX >= maxX || minY >= maxY || minZ >= maxZ) return;
  val g = previews.getContext().size;
  if (
    floorDiv(minX, g) != floorDiv(maxX - 1, g)
    || floorDiv(minY, g) != floorDiv(maxY - 1, g)
    || floorDiv(minZ, g) != floorDiv(maxZ - 1, g)
  ) {
    print(`[LT][WARN] addSliceBox (${minX},${minY},${minZ})-(${maxX},${maxY},${maxZ}) crosses a 1x1x1 block boundary at grid=${g}`);
  }
  val box = LittleTransformableBox(minX, minY, minZ, maxX, maxY, maxZ, slice);
  previews.addWithoutCheckingPreview(LittlePreview(box, makeTileData(blockId, color, hasColor)));
}

function addSlice(
  previews as LittlePreviews,
  minX as int, minY as int, minZ as int,
  maxX as int, maxY as int, maxZ as int,
  sliceName as string,
  blockId as string,
  color as int,
  hasColor as bool
) as void {
  addSliceBox(previews, minX, minY, minZ, maxX, maxY, maxZ, LittleSlice.valueOf(sliceName), blockId, color, hasColor);
}

// Adds a sloped wedge from the sloped face's outward normal (two +-1 axes, one 0 extrusion axis).
// Verified LittleTiles v1.5.87 offline 7-int sliceID map ([I;x0,y0,z0,x1,y1,z1,sliceID], 24 + ordinal):
//   [ 0, 1,-1] -> 24 (X_US_DN_RIGHT)    [-1, 0, 1] -> 28 (Y_ES_WN_RIGHT)    [ 1, 1, 0] -> 32 (Z_WU_ED_RIGHT)
//   [ 0,-1, 1] -> 25 (X_US_DN_LEFT)     [ 1, 0,-1] -> 29 (Y_ES_WN_LEFT)     [-1,-1, 0] -> 33 (Z_WU_ED_LEFT)
//   [ 0, 1, 1] -> 26 (X_DS_UN_RIGHT)    [-1, 0,-1] -> 30 (Y_WS_EN_RIGHT)    [-1, 1, 0] -> 34 (Z_WD_EU_RIGHT)
//   [ 0,-1,-1] -> 27 (X_DS_UN_LEFT)     [ 1, 0, 1] -> 31 (Y_WS_EN_LEFT)     [ 1,-1, 0] -> 35 (Z_WD_EU_LEFT)
function addWedge(
  previews as LittlePreviews,
  minX as int, minY as int, minZ as int,
  maxX as int, maxY as int, maxZ as int,
  nx as int, ny as int, nz as int,
  blockId as string,
  color as int,
  hasColor as bool
) as void {
  val slice = LittleSlice.getSliceFromNormal([nx, ny, nz] as int[]);
  if (isNull(slice)) {
    print(`[LT][WARN] addWedge invalid normal (${nx},${ny},${nz}); need two +-1 axes and one 0 axis`);
    return;
  }
  addSliceBox(previews, minX, minY, minZ, maxX, maxY, maxZ, slice, blockId, color, hasColor);
}

// ---------------------------------------------------------------------------
// Last-write-wins multi-material voxel canvas (0 = empty, 1..N = palette idx).
// Overlapping sculpted parts overwrite earlier indices so flushed boxes are
// strictly disjoint — safe for PlacementMode.all and bag-dissolve math.
// ---------------------------------------------------------------------------

function canvasNew(w as int, h as int, l as int) as int[] {
  return intArrayOf(w * h * l, 0);
}

function canvasSet(voxels as int[], w as int, h as int, l as int, x as int, y as int, z as int, mat as int) as void {
  if (x < 0 || x >= w || y < 0 || y >= h || z < 0 || z >= l) return;
  voxels[x + w * (z + l * y)] = mat;
}

function canvasBox(
  voxels as int[], w as int, h as int, l as int,
  x0 as int, y0 as int, z0 as int,
  x1 as int, y1 as int, z1 as int,
  mat as int
) as void {
  val sx0 = Math.max(0, x0);
  val sy0 = Math.max(0, y0);
  val sz0 = Math.max(0, z0);
  val sx1 = Math.min(w, x1);
  val sy1 = Math.min(h, y1);
  val sz1 = Math.min(l, z1);
  for y in sy0 .. sy1 {
    for z in sz0 .. sz1 {
      for x in sx0 .. sx1 {
        voxels[x + w * (z + l * y)] = mat;
      }
    }
  }
}

function canvasEllipsoid(
  voxels as int[], w as int, h as int, l as int,
  cx as double, cy as double, cz as double,
  rx as double, ry as double, rz as double,
  mat as int
) as void {
  if (rx <= 0.0 || ry <= 0.0 || rz <= 0.0) return;
  val x0 = Math.max(0, Math.floor(cx - rx) as int);
  val y0 = Math.max(0, Math.floor(cy - ry) as int);
  val z0 = Math.max(0, Math.floor(cz - rz) as int);
  val x1 = Math.min(w, Math.ceil(cx + rx) as int);
  val y1 = Math.min(h, Math.ceil(cy + ry) as int);
  val z1 = Math.min(l, Math.ceil(cz + rz) as int);
  val rx2 = rx * rx;
  val ry2 = ry * ry;
  val rz2 = rz * rz;
  for y in y0 .. y1 {
    val dy = (y as double) + 0.5 - cy;
    val dy2 = (dy * dy) / ry2;
    if (dy2 > 1.0) continue;
    for z in z0 .. z1 {
      val dz = (z as double) + 0.5 - cz;
      val dz2 = (dz * dz) / rz2;
      if (dy2 + dz2 > 1.0) continue;
      for x in x0 .. x1 {
        val dx = (x as double) + 0.5 - cx;
        if ((dx * dx) / rx2 + dy2 + dz2 <= 1.0) {
          voxels[x + w * (z + l * y)] = mat;
        }
      }
    }
  }
}

// Tapered capsule from (ax,ay,az,r0) to (bx,by,bz,r1) using squared distances.
function canvasCapsule(
  voxels as int[], w as int, h as int, l as int,
  ax as double, ay as double, az as double,
  bx as double, by as double, bz as double,
  r0 as double, r1 as double, mat as int
) as void {
  val abx = bx - ax;
  val aby = by - ay;
  val abz = bz - az;
  val ab2 = abx * abx + aby * aby + abz * abz;
  val rMax = Math.max(r0, r1);
  if (rMax <= 0.0) return;
  val x0 = Math.max(0, Math.floor(Math.min(ax, bx) - rMax) as int);
  val y0 = Math.max(0, Math.floor(Math.min(ay, by) - rMax) as int);
  val z0 = Math.max(0, Math.floor(Math.min(az, bz) - rMax) as int);
  val x1 = Math.min(w, Math.ceil(Math.max(ax, bx) + rMax) as int);
  val y1 = Math.min(h, Math.ceil(Math.max(ay, by) + rMax) as int);
  val z1 = Math.min(l, Math.ceil(Math.max(az, bz) + rMax) as int);
  for y in y0 .. y1 {
    val py = (y as double) + 0.5;
    for z in z0 .. z1 {
      val pz = (z as double) + 0.5;
      for x in x0 .. x1 {
        val px = (x as double) + 0.5;
        var t = ab2 > 0.0 ? (((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / ab2) : 0.0;
        if (t < 0.0) t = 0.0;
        if (t > 1.0) t = 1.0;
        val dx = px - (ax + abx * t);
        val dy = py - (ay + aby * t);
        val dz = pz - (az + abz * t);
        val r = r0 + (r1 - r0) * t;
        if (dx * dx + dy * dy + dz * dz <= r * r) {
          voxels[x + w * (z + l * y)] = mat;
        }
      }
    }
  }
}

// Mirrors non-empty voxels from x < centerX2/2 to the opposite side across doubled centerX2.
function canvasMirrorX(voxels as int[], w as int, h as int, l as int, centerX2 as int) as void {
  for y in 0 .. h {
    for z in 0 .. l {
      for x in 0 .. w {
        val mat = voxels[x + w * (z + l * y)];
        if (mat == 0) continue;
        val mx = centerX2 - 1 - x;
        if (mx > x && mx >= 0 && mx < w) {
          voxels[mx + w * (z + l * y)] = mat;
        }
      }
    }
  }
}

// Greedy-meshes every material index independently inside each 1x1x1 block.
// paletteBlocks/paletteColors/paletteHasColor are 0-indexed (material index m uses [m - 1]).
function canvasFlush(
  previews as LittlePreviews,
  voxels as int[], w as int, h as int, l as int,
  ox as int, oy as int, oz as int,
  paletteBlocks as string[],
  paletteColors as int[],
  paletteHasColor as bool[]
) as int {
  val g = previews.getContext().size;
  val bx0 = floorDiv(ox, g);
  val by0 = floorDiv(oy, g);
  val bz0 = floorDiv(oz, g);
  val bx1 = floorDiv(ox + w - 1, g);
  val by1 = floorDiv(oy + h - 1, g);
  val bz1 = floorDiv(oz + l - 1, g);
  var boxesAdded = 0;

  for by in by0 .. (by1 + 1) {
    for bz in bz0 .. (bz1 + 1) {
      for bx in bx0 .. (bx1 + 1) {
        val lx0 = Math.max(0, ox - bx * g);
        val ly0 = Math.max(0, oy - by * g);
        val lz0 = Math.max(0, oz - bz * g);
        val lx1 = Math.min(g, ox + w - bx * g);
        val ly1 = Math.min(g, oy + h - by * g);
        val lz1 = Math.min(g, oz + l - bz * g);
        val bw = lx1 - lx0;
        val bh = ly1 - ly0;
        val bl = lz1 - lz0;
        if (bw <= 0 || bh <= 0 || bl <= 0) continue;

        val used = boolArrayOf(bw * bh * bl, false);
        val baseX = bx * g + lx0;
        val baseY = by * g + ly0;
        val baseZ = bz * g + lz0;

        for y in 0 .. bh {
          val cy = baseY + y - oy;
          for z in 0 .. bl {
            val cz = baseZ + z - oz;
            for x in 0 .. bw {
              val localIdx = x + bw * (z + bl * y);
              if (used[localIdx]) continue;
              val cx = baseX + x - ox;
              val mat = voxels[cx + w * (cz + l * cy)];
              if (mat <= 0 || mat > paletteBlocks.length) {
                used[localIdx] = true;
                continue;
              }

              var ex = x + 1;
              while (ex < bw) {
                val i2 = ex + bw * (z + bl * y);
                if (used[i2]) break;
                if (voxels[(baseX + ex - ox) + w * (cz + l * cy)] != mat) break;
                ex += 1;
              }

              var ez = z + 1;
              var zOk = true;
              while (ez < bl && zOk) {
                val czz = baseZ + ez - oz;
                for xx in x .. ex {
                  val i2 = xx + bw * (ez + bl * y);
                  if (used[i2] || voxels[(baseX + xx - ox) + w * (czz + l * cy)] != mat) {
                    zOk = false;
                    break;
                  }
                }
                if (zOk) ez += 1;
              }

              var ey = y + 1;
              var yOk = true;
              while (ey < bh && yOk) {
                val cyy = baseY + ey - oy;
                for zz in z .. ez {
                  val czz = baseZ + zz - oz;
                  for xx in x .. ex {
                    val i2 = xx + bw * (zz + bl * ey);
                    if (used[i2] || voxels[(baseX + xx - ox) + w * (czz + l * cyy)] != mat) {
                      yOk = false;
                      break;
                    }
                  }
                  if (!yOk) break;
                }
                if (yOk) ey += 1;
              }

              for yy in y .. ey {
                for zz in z .. ez {
                  for xx in x .. ex {
                    used[xx + bw * (zz + bl * yy)] = true;
                  }
                }
              }

              val pi = mat - 1;
              val box = LittleBox(baseX + x, baseY + y, baseZ + z, baseX + ex, baseY + ey, baseZ + ez);
              previews.addWithoutCheckingPreview(
                LittlePreview(box, makeTileData(paletteBlocks[pi], paletteColors[pi], paletteHasColor[pi]))
              );
              boxesAdded += 1;
            }
          }
        }
      }
    }
  }

  return boxesAdded;
}

// Convenience single-material formula builder backed by the disjoint voxel canvas.
function addFormula(
  previews as LittlePreviews,
  ox as int, oy as int, oz as int,
  sx as int, sy as int, sz as int,
  blockId as string,
  color as int,
  hasColor as bool,
  pred as function(int,int,int)bool
) as int {
  val voxels = canvasNew(sx, sy, sz);
  for y in 0 .. sy {
    for z in 0 .. sz {
      for x in 0 .. sx {
        if (pred(x, y, z)) {
          voxels[x + sx * (z + sz * y)] = 1;
        }
      }
    }
  }
  return canvasFlush(
    previews, voxels, sx, sy, sz, ox, oy, oz,
    [blockId] as string[],
    [color] as int[],
    [hasColor] as bool[]
  );
}

function addSphere(
  previews as LittlePreviews,
  ox as int, oy as int, oz as int,
  diameter as int,
  blockId as string,
  color as int,
  hasColor as bool,
  hollow as bool,
  thickness as int
) as int {
  val voxels = canvasNew(diameter, diameter, diameter);
  val r = (diameter as double) / 2.0;
  val r2 = r * r;
  val innerR = r - (thickness as double);
  val innerR2 = innerR > 0.0 ? innerR * innerR : 0.0;
  for y in 0 .. diameter {
    val dy = (y as double) + 0.5 - r;
    val dy2 = dy * dy;
    if (dy2 > r2) continue;
    for z in 0 .. diameter {
      val dz = (z as double) + 0.5 - r;
      val dyz2 = dy2 + dz * dz;
      if (dyz2 > r2) continue;
      for x in 0 .. diameter {
        val dx = (x as double) + 0.5 - r;
        val d2 = dyz2 + dx * dx;
        if (d2 <= r2 && (!hollow || d2 > innerR2)) {
          voxels[x + diameter * (z + diameter * y)] = 1;
        }
      }
    }
  }
  return canvasFlush(
    previews, voxels, diameter, diameter, diameter, ox, oy, oz,
    [blockId] as string[],
    [color] as int[],
    [hasColor] as bool[]
  );
}

// ---------------------------------------------------------------------------
// Density, budget & preview inspection (full block span + recursive children)
// ---------------------------------------------------------------------------

function accumulateBlockCounts(previews as LittlePreviews, counts as int[string]) as void {
  val g = previews.getContext().size;
  for i in 0 .. previews.size() {
    val b = previews.get(i).box;
    val bx0 = floorDiv(b.minX, g);
    val by0 = floorDiv(b.minY, g);
    val bz0 = floorDiv(b.minZ, g);
    val bx1 = floorDiv(b.maxX - 1, g);
    val by1 = floorDiv(b.maxY - 1, g);
    val bz1 = floorDiv(b.maxZ - 1, g);
    for by in by0 .. (by1 + 1) {
      for bz in bz0 .. (bz1 + 1) {
        for bx in bx0 .. (bx1 + 1) {
          val key = `${bx},${by},${bz}`;
          counts[key] = (counts has key) ? ((counts[key] as int) + 1) : 1;
        }
      }
    }
  }
  for c in 0 .. previews.childrenCount() {
    accumulateBlockCounts(previews.getChild(c), counts);
  }
}

function countByBlock(previews as LittlePreviews) as int[string] {
  val counts as int[string] = {};
  accumulateBlockCounts(previews, counts);
  return counts;
}

function maxBlockTiles(previews as LittlePreviews) as int {
  val counts = countByBlock(previews);
  var worst = 0;
  for k, v in counts {
    if (v > worst) worst = v;
  }
  return worst;
}

function countSlopesRecursive(previews as LittlePreviews) as int {
  var slopes = 0;
  for i in 0 .. previews.size() {
    if (previews.get(i).box instanceof LittleTransformableBox) {
      slopes += 1;
    }
  }
  for c in 0 .. previews.childrenCount() {
    slopes += countSlopesRecursive(previews.getChild(c));
  }
  return slopes;
}

function hasTranslucentRecursive(previews as LittlePreviews) as bool {
  for i in 0 .. previews.size() {
    val p = previews.get(i);
    if (p.hasColor() && colorAlpha(p.getColor()) < 255) {
      return true;
    }
  }
  for c in 0 .. previews.childrenCount() {
    if (hasTranslucentRecursive(previews.getChild(c))) {
      return true;
    }
  }
  return false;
}

function checkDensity(previews as LittlePreviews) as bool {
  val limit = maxDensity();
  val counts = countByBlock(previews);
  var ok = true;
  for k, v in counts {
    if (v > limit) {
      print(`[LT][WARN] block (${k}) has ${v} tiles (> ${limit} limit)`);
      ok = false;
    }
  }
  return ok;
}

function checkBudget(previews as LittlePreviews, maxBoxes as int) as bool {
  val total = previews.totalSize();
  if (total > maxBoxes) {
    print(`[LT][WARN] box count ${total} exceeds budget ${maxBoxes}`);
    return false;
  }
  return true;
}

function checkBlocks(previews as LittlePreviews) as bool {
  var ok = true;
  for i in 0 .. previews.size() {
    val p = previews.get(i);
    if (isNull(p.getBlock())) {
      print(`[LT][WARN] unresolved block ID "${p.getBlockInfo()}" on tile #${i}`);
      ok = false;
    }
  }
  for c in 0 .. previews.childrenCount() {
    if (!checkBlocks(previews.getChild(c))) ok = false;
  }
  return ok;
}

function checkOverlaps(previews as LittlePreviews) as bool {
  var overlaps = 0;
  val n = previews.size();
  for i in 0 .. n {
    val a = previews.get(i).box;
    for j in (i + 1) .. n {
      val b = previews.get(j).box;
      if (LittleBox.intersectsWith(a, b)) {
        overlaps += 1;
        if (overlaps <= 5) print(`[LT][WARN] overlapping boxes #${i} ${a.toString()} and #${j} ${b.toString()}`);
      }
    }
  }
  var childrenOk = true;
  for c in 0 .. previews.childrenCount() {
    if (!checkOverlaps(previews.getChild(c))) childrenOk = false;
  }
  return overlaps == 0 && childrenOk;
}

function finalize(previews as LittlePreviews) as LittlePreviews {
  previews.combinePreviewBlocks();
  val limit = maxDensity();
  val worst = maxBlockTiles(previews);
  if (worst > limit) {
    print(`[LT][WARN] finalize: worst block has ${worst} tiles (> ${limit} maxAllowedDensity)`);
  }
  return previews;
}

// ---------------------------------------------------------------------------
// ItemStack, SNBT & world placement
// ---------------------------------------------------------------------------

function toItem(previews as LittlePreviews) as IItemStack {
  val nativeStack = ItemStack(LittleTiles.multiTiles);
  LittlePreview.savePreview(previews, nativeStack);
  return nativeStack.wrapper;
}

function fromItem(stack as IItemStack) as LittlePreviews {
  if (isNull(stack)) return null;
  val nativeStack = stack.native;
  if (!nativeStack.hasTagCompound() || !PlacementHelper.isLittleBlock(nativeStack)) return null;
  return LittlePreview.getPreview(nativeStack, false);
}

function toSNBT(previews as LittlePreviews) as string {
  val nativeStack = ItemStack(LittleTiles.multiTiles);
  LittlePreview.savePreview(previews, nativeStack);
  return nativeStack.hasTagCompound() ? nativeStack.getTagCompound().toString() : '{}';
}

function itemToSNBT(stack as IItemStack) as string {
  if (isNull(stack)) return '{}';
  val nativeStack = stack.native;
  if (!nativeStack.hasTagCompound() || !PlacementHelper.isLittleBlock(nativeStack)) return '{}';
  return nativeStack.getTagCompound().toString();
}

function give(player as IPlayer, previews as LittlePreviews) as IItemStack {
  val stack = toItem(previews);
  player.give(stack);
  return stack;
}

function place(world as IWorld, player as IPlayer, pos as IBlockPos, previews as LittlePreviews) as int {
  if (isNull(previews) || previews.isEmptyIncludeChildren()) {
    print('[LT][WARN] place: previews is empty');
    return 0;
  }
  val limit = maxDensity();
  val worst = maxBlockTiles(previews);
  if (worst > limit) {
    print(`[LT][WARN] place: worst block has ${worst} tiles (> ${limit} maxAllowedDensity) — Placement will reject`);
  }
  val vol = previews.getVolumeIncludingChildren();
  if (vol > 512.0) {
    print(`[LT][WARN] place: total volume ${vol} exceeds survival maxPlaceBlocks=512`);
  }
  if (hasTranslucentRecursive(previews)) {
    print('[LT][WARN] place: contains alpha < 255 tiles — survival minimumTransparency=255 may reject');
  }
  val copy = previews.copy();
  copy.removeOffset();
  val pp = PlacementHelper.getAbsolutePreviews(world.native, copy, pos.native, PlacementMode.overwrite_all);
  if (isNull(pp)) {
    print('[LT][WARN] place: PlacementHelper.getAbsolutePreviews returned null');
    return 0;
  }
  val placement = Placement(player.native, pp);
  placement.setPlaySounds(false);
  placement.setIgnoreWorldBoundaries(true);
  val result = placement.tryPlace();
  if (isNull(result)) {
    print(`[LT][WARN] place: tryPlace returned null at (${pos.x},${pos.y},${pos.z}) — check overlaps, survival caps (512 blk / alpha=255), or TooDenseException`);
    return 0;
  }
  return result.tileEntities.length;
}

// ---------------------------------------------------------------------------
// <littletiles:container> dissolve report (ItemLittleBag / LittleIngredients)
// ---------------------------------------------------------------------------

function formatNum(v as double, decimals as int) as string {
  var scale = 1.0;
  for i in 0 .. decimals {
    scale *= 10.0;
  }
  val r = (Math.round(v * scale) as double) / scale;
  return `${r}`;
}

function formatBagReport(previews as LittlePreviews) as string {
  if (isNull(previews) || previews.isEmptyIncludeChildren()) {
    return '[LT bag] empty previews';
  }
  val rawName = previews.hasStructure() ? previews.getStructureName() : null;
  val name = isNull(rawName) ? '(unnamed)' : rawName;
  val g = previews.getContext().size;
  val tiles = previews.totalSize();
  val slopes = countSlopesRecursive(previews);
  val worst = maxBlockTiles(previews);
  val limit = maxDensity();
  val totalVol = previews.getVolumeIncludingChildren();
  val translucent = hasTranslucentRecursive(previews);
  val extracted = LittleIngredient.extract(previews);
  val defaultPerBlock = LittleGridContext.get().maxTilesPerBlock as double;
  val minBagVol = LittleGridContext.getMax().pixelVolume;
  val dyeUnit = dyePerChannelUnit();

  var out = `[LT bag] "${name}" grid=${g} tiles=${tiles}`;
  if (slopes > 0) out += ` (slopes=${slopes})`;
  out += ` maxPerBlock=${worst}/${limit} totalVol=${formatNum(totalVol, 4)} blk`;
  if (worst > limit) out += ' [OVER DENSITY LIMIT!]';
  if (totalVol > 512.0) out += ' [OVER SURVIVAL 512 BLK!]';
  if (translucent) out += ' [ALPHA<255: SURVIVAL RESTRICTED!]';
  if (slopes > 0) out += '\n  note: sloped LittleTransformableBox dissolves as FULL AABB volume in LittleTiles';
  out += `\n  bag: slots=${ItemLittleBag.inventorySize} maxStack=${ItemLittleBag.maxStackSize} dyeMax=${ItemLittleBag.colorUnitMaximum} pureCMYKUnit=${formatNum(dyeUnit, 1)}`;

  var hasBlocks = false;
  var hasColor = false;
  var blockTypes = 0;
  for ing in extracted.getContent() {
    if (isNull(ing)) continue;
    if (ing instanceof BlockIngredient) {
      val bi = ing as BlockIngredient;
      out += '\n  blocks:';
      for entry in bi.getContent() {
        hasBlocks = true;
        blockTypes += 1;
        val id = isNull(entry.block) ? '(missing block)' : (entry.meta == 0 ? entry.block.getRegistryName().toString() : `${entry.block.getRegistryName().toString()}:${entry.meta}`);
        val vol = entry.value;
        val px16 = vol * defaultPerBlock;
        var ratioStr = '';
        if (vol >= 1.0) {
          ratioStr = `1 pc = ${formatNum(vol, 3)} blk`;
        }
        else if (vol > 0.0) {
          ratioStr = `1 blk = ${formatNum(1.0 / vol, 3)} pcs (ceil ${Math.ceil(1.0 / vol) as int})`;
        }
        var note = '';
        if (vol < minBagVol) note += ' [below bag min!]';
        if (vol > (ItemLittleBag.maxStackSize as double)) note += ` [> bag maxStack ${ItemLittleBag.maxStackSize}!]`;
        out += `\n    - ${id}: vol=${formatNum(vol, 6)} blk (${formatNum(px16, 2)} px@16) | ${ratioStr}${note}`;
      }
    }
    else if (ing instanceof ColorIngredient) {
      val ci = ing as ColorIngredient;
      if (!ci.isEmpty()) {
        hasColor = true;
        out += `\n  dye (pure-CMYK equiv; 100%-channel ref = ${formatNum(dyeUnit, 1)}, real dyes differ via EnumDyeColor):`;
        out += `\n    - black=${ci.black} (${formatNum((ci.black as double) / dyeUnit, 4)} ref)`;
        out += `\n    - cyan=${ci.cyan} (${formatNum((ci.cyan as double) / dyeUnit, 4)} ref)`;
        out += `\n    - magenta=${ci.magenta} (${formatNum((ci.magenta as double) / dyeUnit, 4)} ref)`;
        out += `\n    - yellow=${ci.yellow} (${formatNum((ci.yellow as double) / dyeUnit, 4)} ref)`;
      }
    }
  }
  if (blockTypes > ItemLittleBag.inventorySize) {
    out += `\n  [WARN] ${blockTypes} block types exceed bag slots (${ItemLittleBag.inventorySize})`;
  }
  if (!hasBlocks) out += '\n  blocks: none';
  if (!hasColor) out += '\n  dye: none';
  return out;
}

function calcBagYield(previews as LittlePreviews) as LittleIngredients {
  return LittleIngredient.extract(previews);
}

function calcItemBagYield(stack as IItemStack) as string {
  val previews = fromItem(stack);
  if (isNull(previews)) return '[LT bag] held item is not a LittleTiles preview/multitiles';
  return formatBagReport(previews);
}

// Headless top-level verifier for temp scripts/debug/_<name>.zs (no player needed).
function verifyItem(stack as IItemStack, maxBoxes as int) as bool {
  val previews = fromItem(stack);
  if (isNull(previews)) {
    print('[LT verify] ERROR: item is not a LittleTiles preview/multitiles');
    return false;
  }
  val densityOk = checkDensity(previews);
  val budgetOk = maxBoxes > 0 ? checkBudget(previews, maxBoxes) : true;
  val blocksOk = checkBlocks(previews);
  val disjointOk = checkOverlaps(previews);
  val volOk = previews.getVolumeIncludingChildren() <= 512.0;
  val opaqueOk = !hasTranslucentRecursive(previews);
  val ok = densityOk && budgetOk && blocksOk && disjointOk && volOk && opaqueOk;
  print(`[LT verify] ${ok ? 'OK' : 'WARN'} (density=${densityOk} budget=${budgetOk} blocks=${blocksOk} disjoint=${disjointOk} vol<=512=${volOk} opaque=${opaqueOk})`);
  print(formatBagReport(previews));
  print(`[LT snbt] ${toSNBT(previews)}`);
  return ok;
}

// ---------------------------------------------------------------------------
// Dev command: /lt <sphere|bag|snbt|check|place|help>
// ---------------------------------------------------------------------------

val ltCmd as ZenCommand = ZenCommand.create('lt');
ltCmd.getCommandUsage = function (sender) {
  return '/lt <sphere [d] [hollow] [block] [colorHex|none] [give|place|snbt|bag] [grid] [thickness] | bag | snbt | check [maxBoxes] | place [x y z] | help>';
};
ltCmd.requiredPermissionLevel = 0;

val ltTab as IGetTabCompletion = function (server, sender, pos) {
  return StringList.create(['sphere', 'bag', 'snbt', 'check', 'place', 'help']);
};
ltCmd.tabCompletionGetters = [ltTab];

ltCmd.execute = function (command, server, sender, args) {
  if (args.length == 0 || args[0] == 'help') {
    sender.sendMessage('§6/lt sphere [d=32] [hollow=0] [block=littletiles:ltcoloredblock] [color=FF2B7CE9|none] [give|place|snbt|bag] [grid=16] [thickness=2]');
    sender.sendMessage('§6/lt bag §7- dissolve report for held multitiles');
    sender.sendMessage('§6/lt snbt §7- dump held multitiles SNBT to crafttweaker.log');
    sender.sendMessage('§6/lt check [maxBoxes=0] §7- density, budget & bag report for held multitiles');
    sender.sendMessage('§6/lt place [x y z] §7- place held multitiles (default: player pos + 2 in +X)');
    return;
  }

  val sub = args[0];
  if (sub == 'bag') {
    val players = CommandUtils.getPlayers(server, sender, '@p');
    if (players.length == 0) {
      sender.sendMessage('§c[LT] No player found.');
      return;
    }
    val report = calcItemBagYield(players[0].currentItem);
    print(report);
    sender.sendMessage(report);
    return;
  }

  if (sub == 'check') {
    val players = CommandUtils.getPlayers(server, sender, '@p');
    if (players.length == 0) {
      sender.sendMessage('§c[LT] No player found.');
      return;
    }
    val previews = fromItem(players[0].currentItem);
    if (isNull(previews)) {
      sender.sendMessage('§c[LT] Hold a LittleTiles multitiles/preview item.');
      return;
    }
    val maxBoxes = args.length >= 2 ? (args[1] as int) : 0;
    val densityOk = checkDensity(previews);
    val budgetOk = maxBoxes > 0 ? checkBudget(previews, maxBoxes) : true;
    val blocksOk = checkBlocks(previews);
    val disjointOk = checkOverlaps(previews);
    val volOk = previews.getVolumeIncludingChildren() <= 512.0;
    val opaqueOk = !hasTranslucentRecursive(previews);
    val ok = densityOk && budgetOk && blocksOk && disjointOk && volOk && opaqueOk;
    val report = formatBagReport(previews);
    val status = `${ok ? '§a[LT check] OK' : '§e[LT check] WARN'} (density=${densityOk} budget=${budgetOk} blocks=${blocksOk} disjoint=${disjointOk} vol<=512=${volOk} opaque=${opaqueOk})`;
    print(status);
    print(report);
    sender.sendMessage(`${status}\n${report}`);
    return;
  }

  if (sub == 'snbt') {
    val players = CommandUtils.getPlayers(server, sender, '@p');
    if (players.length == 0) {
      sender.sendMessage('§c[LT] No player found.');
      return;
    }
    val snbt = itemToSNBT(players[0].currentItem);
    if (snbt == '{}') {
      sender.sendMessage('§c[LT] Hold a LittleTiles multitiles/preview item.');
      return;
    }
    print(`[LT snbt] ${snbt}`);
    sender.sendMessage(`§a[LT] SNBT printed to crafttweaker.log (${snbt.length} chars)`);
    return;
  }

  if (sub == 'place') {
    val players = CommandUtils.getPlayers(server, sender, '@p');
    if (players.length == 0) {
      sender.sendMessage('§c[LT] No player found.');
      return;
    }
    val pl = players[0];
    val previews = fromItem(pl.currentItem);
    if (isNull(previews)) {
      sender.sendMessage('§c[LT] Hold a LittleTiles multitiles/preview item.');
      return;
    }
    val targetPos = args.length >= 4
      ? IBlockPos.create(args[1] as int, args[2] as int, args[3] as int)
      : IBlockPos.create(pl.position.x + 2, pl.position.y, pl.position.z);
    val placed = place(pl.world, pl, targetPos, previews);
    sender.sendMessage(`§a[LT] Placed ${placed} TileEntityLittleTiles at ${targetPos.x},${targetPos.y},${targetPos.z}`);
    return;
  }

  if (sub == 'sphere') {
    val rawD = args.length >= 2 ? (args[1] as int) : 32;
    val d = Math.clamp(rawD, 1, 96);
    val hollow = args.length >= 3 && (args[2] == '1' || args[2] == 'true');
    val blockId = args.length >= 4 ? args[3] : 'littletiles:ltcoloredblock';
    val colorStr = args.length >= 5 ? args[4] : 'FF2B7CE9';
    val mode = args.length >= 6 ? args[5] : 'give';
    val grid = args.length >= 7 ? (args[6] as int) : 16;
    val thickness = args.length >= 8 ? Math.max(1, args[7] as int) : 2;
    if (!isValidGrid(grid)) {
      sender.sendMessage(`§c[LT] Invalid grid ${grid} (allowed: 1,2,4,8,16,32)`);
      return;
    }
    val hasColor = colorStr != 'none' && colorStr != '-';
    val color = hasColor ? parseHexColor(colorStr) : -1;

    val p = createPreviews(grid, hollow ? `Hollow Sphere ${d}` : `Sphere ${d}`);
    val rawBoxes = addSphere(p, 0, 0, 0, d, blockId, color, hasColor, hollow, thickness);
    finalize(p);
    val finalBoxes = p.totalSize();
    print(`[LT sphere] grid=${grid} d=${d} hollow=${hollow} thickness=${thickness} block=${blockId} color=${hasColor ? colorStr : 'none'} rawBoxes=${rawBoxes} finalBoxes=${finalBoxes}`);

    if (mode == 'snbt') {
      val snbt = toSNBT(p);
      print(`[LT snbt] ${snbt}`);
      sender.sendMessage(`§a[LT] Sphere SNBT logged (${finalBoxes} boxes, ${snbt.length} chars)`);
    }
    else if (mode == 'bag') {
      val report = formatBagReport(p);
      print(report);
      sender.sendMessage(report);
    }
    else if (mode == 'place') {
      val players = CommandUtils.getPlayers(server, sender, '@p');
      if (players.length == 0) {
        sender.sendMessage('§c[LT] No player found.');
        return;
      }
      val pl = players[0];
      val targetPos = IBlockPos.create(pl.position.x + 2, pl.position.y, pl.position.z);
      val placed = place(pl.world, pl, targetPos, p);
      sender.sendMessage(`§a[LT] Placed sphere (${finalBoxes} boxes, ${placed} TEs) at ${targetPos.x},${targetPos.y},${targetPos.z}`);
    }
    else {
      val players = CommandUtils.getPlayers(server, sender, '@p');
      if (players.length == 0) {
        sender.sendMessage('§c[LT] No player found.');
        return;
      }
      give(players[0], p);
      val report = formatBagReport(p);
      print(report);
      sender.sendMessage(`§a[LT] Gave sphere (${finalBoxes} boxes)\n${report}`);
    }
    return;
  }

  CommandUtils.notifyWrongUsage(command, sender);
};
ltCmd.register();
