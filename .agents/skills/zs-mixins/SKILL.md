---
name: zs-mixins
description: Write/edit ZenUtils bytecode mixins (#loader mixin) in scripts/mixin/ to patch mod Java classes. Do NOT load for normal scripts or recipes — use zs instead.
---

## Structure & conventions

- `#loader mixin` scripts live in `scripts/mixin/<mod>.zs` (or subfolders). **Not reloadable.**
- Shared bridges: `scripts/mixin/<mod>/shared.zs` (or `cases/`, `common/`).
- Always guard with `#modloaded <modid>` (and `#sideonly client` for client-only targets). Name classes `Mixin<TargetClassName>`, comment **why** above each class, and use `// NO-OP` for empty `Overwrite` bodies.

## Gotchas

- **Unavailable here:** `mods.zenutils.*` helpers and `crafttweaker.*` types — all types are native (follow `zs` casting rules: right-hand by default, left-hand only to mutate a returned `List` in place).
- **`this0`:** already typed as the single target class (including private/protected/inherited members) — do **not** cast `this0` to its own target type. With 2+ `targets`, `this0` does not exist (take the instance from a parameter). For static members, use `#mixin Shadow`.
- **Nested targets:** must use binary `$` names (`Outer$Inner`); `.` logs a WARNING, degrades `this0` to `Object`, and silently skips the mixin.
- **Silent stubs:** a script error injects a stub that NPEs at first call — verify with `pnpm mc zs check` or check `crafttweaker.log` for `[ERROR]`.
- **Fast boot check:** mixin loading finishes ~20s into boot (`MixinZS loaded.` in `logs/debug.log`).
- **Exposing private members:** unannotated methods in a mixin `zenClass` are injected directly into the target class so normal scripts can call them.

## Syntax

`#mixin` annotations are preprocessors — **no blank lines** between `#mixin`, optional `#{ ... #}` block, and the method/field. Gson lenient JSON (unquoted keys, single quotes, `//`, `=`/`=>`, `;`) — **trailing commas are rejected**. Full reference: `~docs/ZenUtils.wiki/ZenExpansion/Mixin.md`.

```zs
#mixin { targets: 'com.example.Target' } // or targets: ['pkg.A', 'pkg.B']
zenClass MixinTarget {
  #mixin Static
  #mixin ModifyConstant
  #{
  #  method: '<clinit>',
  #  constant: { intValue: 41472 }
  #}
  function buff(value as int) as int { return 2000000000; }
}
```

- **Callbacks:** `mixin.CallbackInfo` (`ci.cancel()`), `mixin.CallbackInfoReturnable` (`getReturnValue()` returns `Object` → cast), `mixin.Operation` (`original.call(...)` returns `Object` → cast).
- **Parameter annotations (`Local`, `Share`, `Cancellable`):** `parameter` defaults to `-1` (last). `Local` with `ref: true` uses a 1-length array (`T[]`, read/write `[0]`). Because ZS drops parameter names, set explicit `ordinal`/`index`/`name` (or `argsOnly: true`) if implicit lookup fails.

## Cross-loader bridge (for `#reloadable` logic)

Keep the mixin hook thin and delegate to a static function field on `zenClass Op` in `shared.zs` (`#loader mixin`), then assign the implementation inside a `#reloadable` script.

## Discovering bytecode targets

ZenUtils hardcodes `remap = false`: `method` and `at.target` must match **bytecode (SRG/obf)** names (method bodies can still use MCP names). Two different needs, two different tools:

- **Pre-mixin source** of a mod as shipped — `pnpm mod-source <modid>` (see `zs`), or `javap -p -c -cp 'mods/mod.jar' com.example.ClassName` (`-p` matters: Mixin targets are often `private`).
- **Post-mixin bytecode** — what the mixins on this machine actually produced — only exists in `.mixin.out/class/`, which Mixin writes when class export is on.

```bash
javap -p -c -cp 'mods/mod.jar' com.example.ClassName
bash .agents/skills/zs-mixins/decomp-mixin.sh .mixin.out/class/path/Target.class
bash .agents/skills/zs-mixins/decomp-mixin.sh --force .mixin.out/class/path/Target.class
```

`decomp-mixin.sh` uses the first `cfr*.jar` in the instance root (override with `$CFR_JAR`; a set-but-unresolvable `$CFR_JAR` is an error), prints the source, caches it as `<Class>.java` next to the `.class`, and re-decompiles only when the class is newer — `--force` skips that check, which is what a same-second rewrite or an older `.class` extracted from a jar needs.
