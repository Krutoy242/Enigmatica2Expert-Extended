#modloaded probezs zenutils

// RMI producers are gone (socket bridge owns cmd/join now — see
// e2ee-agent). This file keeps only the Op.onKeyword shape so the
// (also disabled) bracket hook in mixin.zs has nothing to trip on:
// any stray __cmd__ bracket answers ERR:unknown instead of NPEing.

// FIXME: This script should be reloadable, but
// When agents changing code and make syntax mistakes,
// /ct reload breaking all the reloadable scripts. So,
// after one unlucky reload, agent can't fix use commands anymore and
// forced to restart Minecraft.
// #reloadable

scripts.mixin.probezs.shared.Op.onKeyword
  = function (expr as string) as string {
    val err = 'ERR:unknown:' ~ expr;
    print(err);
    return err;
  };
