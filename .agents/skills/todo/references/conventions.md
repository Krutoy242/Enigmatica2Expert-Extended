# E2EE-TODO Conventions

## Lifecycle

- Open task: `- [ ] <emoji> <text>` (top of section by default).
- In progress: `node .agents/skills/todo/e2ee-todo.mjs start <id>` sets `- [x] `; revert with `node .agents/skills/todo/e2ee-todo.mjs unstart <id>`.
- Done / dropped: `node .agents/skills/todo/e2ee-todo.mjs complete <id>` deletes the entry and its indented child lines (git history is the archive).
- Impossible to implement: `node .agents/skills/todo/e2ee-todo.mjs move <id> --to unable-to --append ' - <reason>'` strips the checkbox automatically and preserves the rationale.

## Section Styles

- Checkbox sections (`- [ ] ` / `- [x] `): Recent tasks (`bugfixes`, `new-features`, `recipe-design`, `questbook-docs`, `endgame-expansion`) and Long-Term groups (`performance`, `nogui-mode`, `battle-expansion`, `flora-fauna-expansion`, `nuclear-expansion`, `multiplayer-expansion`, `skyblock-expansion`, `mods`, `other`).
- Plain-bullet sections (`- `): `vaultopic-feature-ideas/fixes`, `vaultopic-feature-ideas/new-feats`, `todo-e2ee-v2-0`, `unable-to`, and `challenges-ideas`.
- Sections are parsed live from `TODO.md`; always trust `node .agents/skills/todo/e2ee-todo.mjs sections` if headings were added or renamed.

## Common Emojis

| Emoji       | Usage                                                             |
| ----------- | ----------------------------------------------------------------- |
| `✏️`        | Recipe, craft, balance, or tweak (default for checkbox sections)  |
| `📖`        | Questbook, HEI/JEI docs, tooltips, descriptions                   |
| `♻️`        | ZenScript (`𝓩𝓢`) refactor or cleanup                              |
| `🔨`        | Tinkers' Construct tools, traits, modifiers, crafting             |
| `🔴`        | Remove a mod or feature                                           |
| `🟢`        | Candidate mod to add (`mods` section, bold mod name `**Mod**`)    |
| `🟠`        | Mod version pin (`Do not update **Mod** - reason`, top of `mods`) |
| `⛏️`        | Mining, harvest levels, pickaxes, ores                            |
| `🌍`        | Worldgen, dimensions, planets, biomes, structures                 |
| `📀`        | Mod mechanics, machines, configs, misc technical fixes            |
| `⚡`        | TPS/FPS performance, chunk loading, lag                           |
| `☢️`        | NuclearCraft / QMD / radiation                                    |
| `🚀`        | Advanced Rocketry / space                                         |
| `🐛`        | Mod bug or upstream issue report                                  |
| `🛡️`        | Armor / ConArm                                                    |
| `🎁`        | Loot crates, rewards, bonus chests                                |
| `💡` / `✨` | Exploratory feature idea                                          |

## Placement & Grouping

- New items insert at index 0 of the target section by default, preserving any blank line or intro prose under the heading.
- `mods` keeps `🟠 Do not update **Mod** - reason` entries grouped at the top and `🟢 Add **Mod**` entries below them; use `--after <id>` or `--bottom` for new `🟢` entries.
- Child notes attach to their parent item with `--child` on `add` or `--add-child` on `edit` (two-space indented `*` in normal sections, two-space indented `>` in `challenges-ideas`).

## Safe Quoting & Command Examples

Never put backticks inside double quotes in bash. Use `--text - <<'EOF'` (safe for both backticks and apostrophes), `--text-file <path>` (cross-shell), or single quotes `'...'` when there are no apostrophes.

```bash
# Safe for backticks AND apostrophes (recommended default):
node .agents/skills/todo/e2ee-todo.mjs add --section bugfixes --emoji '⛏️' --text - <<'EOF'
`Tinker's` pickaxe can't mine `Osmium Ore`
EOF

# Safe check via stdin:
node .agents/skills/todo/e2ee-todo.mjs check - <<'EOF'
`Osmium Ore` harvest level too low
EOF

# Single quotes (safe for backticks when there are no apostrophes):
node .agents/skills/todo/e2ee-todo.mjs add --section bugfixes --emoji '⛏️' --text '`Osmium Ore` harvest level too low'
node .agents/skills/todo/e2ee-todo.mjs edit a1b2c3 --append ' [https://example.com/issue/1](https://example.com/issue/1)'
node .agents/skills/todo/e2ee-todo.mjs start a1b2c3
node .agents/skills/todo/e2ee-todo.mjs complete a1b2c3
node .agents/skills/todo/e2ee-todo.mjs move a1b2c3 --to unable-to --append ' - blocked by upstream mod'
node .agents/skills/todo/e2ee-todo.mjs move a1b2c3 d4e5f6 --to endgame-expansion

```
