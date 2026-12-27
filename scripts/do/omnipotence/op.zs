#reloadable
#priority 2000
#modloaded zenutils

import crafttweaker.player.IPlayer;
import crafttweaker.world.IVector3d;
import crafttweaker.world.IWorld;
import native.net.minecraft.util.EnumParticleTypes;
import crafttweaker.util.Math.sin;
import crafttweaker.util.Math.cos;

zenClass Op {
  zenConstructor() {}

  var onGrantList as [function(IPlayer)void] = [] as [function(IPlayer)void];
  function onGrant(fnc as function(IPlayer)void) as void {
    val next = [] as [function(IPlayer)void];
    for existing in onGrantList { next.add(existing); }
    next.add(fnc);
    onGrantList = next;
  }

  var onTickList as [function(IPlayer)void] = [] as [function(IPlayer)void];
  function onTick(fnc as function(IPlayer)void) as void {
    val next = [] as [function(IPlayer)void];
    for existing in onTickList { next.add(existing); }
    next.add(fnc);
    onTickList = next;
  }

  var onRevokeList as [function(IPlayer)void] = [] as [function(IPlayer)void];
  function onRevoke(fnc as function(IPlayer)void) as void {
    val next = [] as [function(IPlayer)void];
    for existing in onRevokeList { next.add(existing); }
    next.add(fnc);
    onRevokeList = next;
  }

  var isOmnipotentList as [function(IPlayer)bool] = [] as [function(IPlayer)bool];
  function isOmnipotent(fnc as function(IPlayer)bool) as void {
    val next = [] as [function(IPlayer)bool];
    for existing in isOmnipotentList { next.add(existing); }
    next.add(fnc);
    isOmnipotentList = next;
  }

  function grant(player as IPlayer) as void {
    if (isNull(player?.world) || player.world.remote) return;
    val list = onGrantList;
    for fnc in list { fnc(player); }
    applyAttributes(player);
    effect(player);
  }

  function tick(player as IPlayer) as void {
    if (isNull(player?.world) || player.world.remote) return;
    val list = onTickList;
    for fnc in list { fnc(player); }
  }

  function revoke(player as IPlayer) as void {
    if (isNull(player?.world) || player.world.remote) return;
    val list = onRevokeList;
    for fnc in list { fnc(player); }
    removeAttributes(player);
  }

  function isPlayerOmnipotent(player as IPlayer) as bool {
    if (isNull(player)) return false;
    val list = isOmnipotentList;
    if (list.length <= 0) return false;
    for fnc in list {
      if (fnc(player)) return true;
    }
    return false;
  }

  function isPendingOmnipotentce(player as IPlayer) as bool {
    if (isNull(player)) return false;
    val list = isOmnipotentList;
    if (list.length <= 0) return false;
    var isPass = false;
    var isFail = false;
    for fnc in list {
      if (fnc(player)) isPass = true;
      else isFail = true;
      if (isPass && isFail) return true;
    }
    return false;
  }

  // Register attribute to automatically operate with it on events
  var attributeIDs as [string] = [] as [string];
  var attributeUUIDs as [string] = [] as [string];
  var attributeVals as [float] = [] as [float];
  var attributeOps as [int] = [] as [int];
  function regAttribute(id as string, uuid as string, value as float, operator as int = 0) as void {
    val nextIDs = [] as [string];
    for existing in attributeIDs { nextIDs.add(existing); }
    nextIDs.add(id);
    val nextUUIDs = [] as [string];
    for existing in attributeUUIDs { nextUUIDs.add(existing); }
    nextUUIDs.add(uuid);
    val nextVals = [] as [float];
    for existing in attributeVals { nextVals.add(existing); }
    nextVals.add(value);
    val nextOps = [] as [int];
    for existing in attributeOps { nextOps.add(existing); }
    nextOps.add(operator);
    attributeUUIDs = nextUUIDs;
    attributeVals = nextVals;
    attributeOps = nextOps;
    attributeIDs = nextIDs;
  }

  // Should be called on Player clone event
  function applyAttributes(player as IPlayer) as void {
    if (isNull(player?.world) || player.world.remote) return;
    val ids = attributeIDs;
    val uuids = attributeUUIDs;
    val vals = attributeVals;
    val ops = attributeOps;
    for i, id in ids {
      scripts.do.omnipotence.utils.setAttribute(
        player,
        id,
        uuids[i],
        vals[i],
        ops[i]);
    }
  }

  // ///////////////////////////////////////////////////////////////////////////////////////
  // Private
  // ///////////////////////////////////////////////////////////////////////////////////////
  function removeAttributes(player as IPlayer) as void {
    if (isNull(player?.world) || player.world.remote) return;
    val ids = attributeIDs;
    val uuids = attributeUUIDs;
    for i, id in ids {
      scripts.do.omnipotence.utils.remAttribute(
        player,
        id,
        uuids[i]);
    }
  }

  function effect(player as IPlayer) as void {
    if (!player.world.remote) {
      val cat = player.world.catenation();
      val pi = 3.1415926535897931;
      val vel = IVector3d.create(0.1, 0.1, 0.1);
      for i in 0 .. 60 {
        val a = 0.1 * i;
        cat.then(function (w, c) {
          particles(player.world, player.x + cos(a) * a, player.y + a / 2, player.z + sin(a) * a, vel, 10);
          particles(player.world, player.x + cos(a + pi) * a, player.y + a / 2, player.z + sin(a + pi) * a, vel, 10);
        });
      }
      cat.start();
    }
  }

  var particles as function(IWorld,double,double,double,IVector3d,int)void
    = function (world as IWorld, x as double, y as double, z as double, vel as IVector3d, amount as int) as void {
      if (!world.remote) {
        (world.native as native.net.minecraft.world.WorldServer).spawnParticle(
          EnumParticleTypes.VILLAGER_HAPPY,
          x, y, z, amount, 0.1, 0.1, 0.1, 0.1, 0);
      }
    };
}
static op as Op = Op();
