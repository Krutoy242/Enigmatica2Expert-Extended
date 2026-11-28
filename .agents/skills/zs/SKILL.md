---
name: zs
description: Write, validate, and hot-reload ZenScript (.zs) in scripts/ (recipes, JEI reload, native registries). Load for .zs edits or recipe testing; use zs-mixins for #loader mixin.
---

## Lookups

- **Signatures:** `pnpm zsfind <query...>` — searches `~docs/ct-dump` & `~docs/ct-dump-native` (`pnpm zsfind --help` for query syntax).
- **Mod source:** `pnpm mod-source <modid>` — prints version-pinned local source path to stdout (`--help` for flags).
- **ZenUtils wiki:** browse `~docs/ZenUtils.wiki/` locally, or fetch remotely via `bash .agents/skills/zs/zenutils.sh <folder/page>` (a trailing `.md` and a leading `/` are fine).
- **SRG ↔ MCP names:** `7z x config/mcp_stable-39-1.12.zip -so fields.csv | rg <pattern>` (fields) and `... -so methods.csv | rg <pattern>` (methods — what `func_*` targets need). Both names work in native access.

## Testing & hot-reloading in-game

Prefer hot-reload (~seconds) over restarting MC (~4 min) for `#reloadable` `.zs` changes:

1. Ensure the script has `#reloadable`.
2. Run `pnpm mc zs reload` (alias `pnpm ct-reload`) — runs `zs check`, aborts on error, otherwise executes `/ct reload` and scans `crafttweaker.log` for new errors (`--skip-check` if already checked).
3. For recipe/JEI display edits in SinglePlayer, run `pnpm mc cmd 'ct jeiReload'` (`/ct reload` skips JEI refresh; integrated server + player sender only — does not work on dedicated servers).
4. **Done when:** commands exit 0 and `crafttweaker.log` reports no new `[ERROR]`/`[FATAL]` lines.

- Check only (syntax, `#modloaded`, `#loader mixin`, ASM bytecode): `pnpm mc zs check` (alias `pnpm ct-syntax`).
- **Reboot MC (`reducer`) only for non-reloadable changes:** `#loader mixin`, `#loader contenttweaker`, handlers unsupported by `zenrecipereloading`, or non-`#reloadable` scripts.
- For live world commands, NBT, or inventory checks, use `test-mc`.

## Repo conventions

- Folders: `scripts/mods/` (per-mod; subfolder when large), `scripts/loot/`, `scripts/lib/` (shared libs).
- **Optional-mod hooks:** keep core logic + static callback list in `scripts/lib/` without importing optional mods; put `#modloaded <modid>` registrars under `scripts/lib/<name>/mod/`.
- **Pack helpers:** `craft.remake` / `Grid` (`scripts/craft/`), `Purge(...)` (`scripts/lib/purge/`), `scripts.lib.tooltip.desc` (`desc.jei`, `desc.tooltip`, `desc.both`; auto-prefixed `tooltips.lang.`).
- **Directives:** `#priority` is **inverted** (higher = earlier: `100` before `0` before `-10`). `#loader contenttweaker` for `VanillaFactory`/`IItemUse`; default loader for recipes/JEI; `#modloaded a b` skips unless all present; `#ignoreBracketErrors` for optional-mod brackets.

## Language, casting & collection quirks

- **No `try-catch`, no `new`** (`MyClass()`). Function params are `val` (copy to `var` to reassign).
- **Null checks:** `isNull(x)` / `!isNull(x)` — never `x == null` on objects.
- **`zenClass` visibility:** cannot see module-level `function` in the same file — put helpers in another file and `import` them.
- **Statics:** `static name` (not `static var`); static functions use variable syntax (`static fn as function()void = function() as void { ... };`). Script-level `static` always infers `any` — must type-annotate (`static x as T = ...;`; `zenClass` statics infer normally). `static` fields are **final at runtime** (`IllegalAccessError`, not caught by `zs check`) — use a mutable map (`static flags as bool[string] = {};`) for global state.
- **Cast on the right by default (`expr as T`):** emits real conversion; left-hand `val x as T = expr` only relabels the local and fails later with `VerifyError` (kills whole file) or `IncompatibleClassChangeError`. Native downcasts and `.native`/`.wrapper` must be right-hand.
- **Only two left-hand cast exceptions:**
  1. Narrowing `crafttweaker.*` types (`val p as IPlayer = entity;` — unchecked, fails at first member access).
  2. Aliasing a live native `List` to mutate in place (`val l as [T] = list;` — right-hand `list as [T]` returns a detached copy when `T` matches the Java generic).
- **Object → primitive:** double-cast via wrapper (`obj as Integer as int`, `obj as Double as double`).
- **Arrays vs lists:** `T[]` is **immutable** (`.add()` silently fails); `[T]` is mutable. Native collection → `T[]` never works (`ClassCastException`/`VerifyError`) — use `[T]`. Never return bare `[]` (compiles to `IAny[]` → `VerifyError`); use `[] as T[]`. Contextual typing wins; primitives never mix; objects share a common super-interface (`[<item>, <liquid>]` → `IIngredient[]`).
- **Maps:** prefer ZS `V[K]` and `[T]` over Java collections. `map[k]` primitives are nullable (cast before use). Maps cannot hold functions — use parallel `[string]` + `[function(T)void]` lists (see `scripts/debug/dump/main.zs`). Native `Map` uses `.length` / `for k in map` (not `.size()`/`.keySet()`); `entrySet()` entries need `val e = _e as native.java.util.Map.Entry;`.
- **Edge cases:** `IItemStack.native` returns a **copy** (same in CoT `onToolDamage`/`onArmorDamaged` — reach the live stack via `entity.getItemStackFromSlot(slot)` + `ItemStack.areItemStacksEqual`). `IData.asString()` prints doubled `as byte[] as byte[]` (drop one). `world.time` freezes when daylight cycle is off — use `world.worldInfo.worldTotalTime`. Global `min`/`max` only accept matching primitive types (no auto-widening). Imported enums work bare (`[head, chest, legs, feet] as IEntityEquipmentSlot[]`).

## Native access

- `import native.<pkg>.<Class>;`, `.native` / `.wrapper`, MCP or SRG names, JavaBean properties, `Iterable<T>` / `.length` / `[T]`, `==`/`!=` (`Objects.equals`). Only `string` (no `char`/`CharSequence`); no varargs (pass `T[]`).
- `zenClass` can extend 1 native class + native interfaces (SRG overrides). Blacklisted: file I/O, networking, threading, Mixin/ASM, `sun.*`/`jdk.*`, `Class` reflection.

## Troubleshooting

- **Silently skipped script:** `Loading Script:` logs even for skipped files — check for `Ignoring script {...} due to the following #modloaded preprocessor settings`.
- **Runtime command errors:** `An unknown error occurred...` logs the Java stacktrace to the **tail of `logs/debug.log`**, not `crafttweaker.log`.
