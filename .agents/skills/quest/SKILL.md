---
name: quest
description: Edit FTB Quests (.snbt) tasks, rewards, chapters, and quest lang keys under config/ftbquests/ and resources/ftbquests/lang/.
---

## File locations

- Quests: `config/ftbquests/normal/chapters/<chapter>/<quest>.snbt` (`index.snbt` for chapter order).
- Reward tables: `config/ftbquests/normal/reward_tables/<uid>.snbt` (`index.snbt` = 0-based index for `choice` rewards).
- Lang: `resources/ftbquests/lang/*.lang` is generated. `pnpm dev:ftbq_cleanup` converts new plain-text quest fields into `{q.*}` keys (the text is written into **every** locale, so re-wording a quest wipes its translations), keeps `{e2ee.reward.*}` table titles and `ftbquests.*` GUI keys, drops the rest, then sorts. It never langifies a plain-text reward-table `title` — wrap it in `{e2ee.reward.<table uid>}` by hand first.
- Dynamic runtime keys (`{q.zs.*}`): `scripts/mods/ftbquests/lang.zs` (writes to client `I18n` directly because `game.setLocalization()` does not reach FTBQuests).

## Quest SNBT schema

```snbt
{
  title: "{q.mod.quest.name}",  // optional (defaults to first task item)
  icon: "mod:item",              // optional
  x: 0.0d, y: 0.0d,             // required
  shape: "square", size: 0.75d, optional: 1b, hide_dependency_lines: 1b, disable_toast: 1b, can_repeat: 1b,
  text: ["{q.mod.quest.desc}"], // required
  dependencies: ["<uid>"],
  tasks: [{
    uid: "8hexchars", type: "item",
    items: [{ item: "mod:item 1 meta" }], // or { id: "mod:item", Count: 1b, Damage: 0s, tag: {...} }; array = OR
    count: 1L, consume_items: 0b, ignore_damage: 1b, ignore_nbt: 1b, only_from_crafting: 0b, partial_results: 1b
  }],
  rewards: [ /* unique 8-char hex uid per entry */ ]
}
```

## Reward types

- **Item:** `{ uid: "...", type: "item", item: "mod:item", count: 1 }`
- **Loot crate (custom):** `{ uid: "...", type: "custom", title: "{e2ee.quest.<type>}", icon: { id: "ftbquests:lootcrate", tag: { type: "<type>" } }, tags: ["loot"] }` (check existing quests or `resources/ftbquests/lang/` for valid `<type>` values).
- **Auto-invisible scripted reward:** `type: "custom"`, `auto: "invisible"`, `team_reward: 1b`, omit `icon` (handled in `scripts/mods/ftbquests/custom_rewards.zs`).
- **Choice:** `{ uid: "...", type: "choice", table: <0-based index in reward_tables/index.snbt> }`
- **XP:** `{ uid: "...", type: "xp_levels", xp_levels: 50 }`

## Lang & commits

- Key pattern: `q.<mod>.<quest>.name`, `q.<mod>.<quest>.desc`, `{e2ee.quest.<type>}`; use `§` color codes and literal `\n`.
- Follow `.agents/AGENTS.md` for commits. `git add -p` is interactive and stalls an agent shell, so stage by path (`git add resources/ftbquests/lang/en_us.lang`) or use `GIT_SEQUENCE_EDITOR=true`-style non-interactive staging instead.
