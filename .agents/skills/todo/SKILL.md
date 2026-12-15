---
name: todo
description: Manage the Enigmatica 2 Expert Extended (E2EE) modpack TODO list stored in public GitHub Gist b4a22715ac048ee42a33cb3e643bf76f (TODO.md). Use when asked to add, search, list, edit, append, move, start, or complete E2EE / Minecraft modpack tasks, bugs, or ideas ("запиши в todo по майнкрафту", "добавь в е2е туду", "add to E2EE todo", "check minecraft todo").
---

# E2EE TODO

Run `node .agents/skills/todo/e2ee-todo.mjs` for every read and write—never edit or PATCH the gist directly with `gh gist view` or `jq`.

## Workflow

1. Run `node .agents/skills/todo/e2ee-todo.mjs sections` to inspect live section slugs and `node .agents/skills/todo/e2ee-todo.mjs search '<keywords>'` to locate existing items or avoid duplicates.
2. Choose the exact command for the user's intent, consulting `references/conventions.md` for emoji, grouping, and heredoc quoting examples when unsure.
3. Report the exact changed line, section slug, item ID, and updated gist timestamp returned by the CLI.

## Commands

- List live sections and styles: `node .agents/skills/todo/e2ee-todo.mjs sections`
- Search items and child notes: `node .agents/skills/todo/e2ee-todo.mjs search '<query>'`
- List items in a section or in progress: `node .agents/skills/todo/e2ee-todo.mjs list [--section <slug>] [--wip] [--limit <n>]`
- Show one item with child lines and revision hash: `node .agents/skills/todo/e2ee-todo.mjs show <id>`
- Check for duplicates without writing: `node .agents/skills/todo/e2ee-todo.mjs check '<text>'` or `node .agents/skills/todo/e2ee-todo.mjs check -` (stdin) or `node .agents/skills/todo/e2ee-todo.mjs check --text-file <path>`
- Add a new item (top of section by default): `node .agents/skills/todo/e2ee-todo.mjs add --section <slug> (--text '<text>'|--text -|--text-file <path>) [--emoji '<e>'|--no-emoji] [--child '<note>'|--child -] [--after <id>|--before <id>|--bottom] [--force] [--dry-run]`
- Mark item(s) in progress (`[ ]` -> `[x]`): `node .agents/skills/todo/e2ee-todo.mjs start <id...>`
- Return item(s) to open (`[x]` -> `[ ]`): `node .agents/skills/todo/e2ee-todo.mjs unstart <id...>`
- Complete or delete item(s) and their child blocks: `node .agents/skills/todo/e2ee-todo.mjs complete <id...>`
- Update text, append a note/URL, swap emoji, or add child lines: `node .agents/skills/todo/e2ee-todo.mjs edit <id> [--text '<body>'|--text -|--text-file <path>] [--append '<suffix>'|--append -] [--emoji '<e>'|--no-emoji] [--add-child '<note>'|--add-child -] [--clear-children] [--force] [--rev <rev>]`
- Move item(s) with child blocks across sections: `node .agents/skills/todo/e2ee-todo.mjs move <id...> --to <slug> [--after <id>|--before <id>|--bottom] [--append '<suffix>'|--append -] [--force] [--rev <rev>]`

## Strict Rules

- Never guess an item ID or section slug; always obtain them from `search`, `list`, or `sections`.
- Never pass text containing backticks inside double-quoted bash arguments; pass `--text -` (or `--append -` / `check -`) with a single-quoted heredoc `<<'EOF'` (or `--text-file <path>`) whenever text has backticks or apostrophes, or single quotes `'...'` when it has no apostrophes.
- Never use `start` (`[x]`) for finished tasks—in E2EE-TODO `[x]` means in progress, while completed tasks are removed with `complete`.
- Write item text in concise English with `` `backticks` `` around item, block, fluid, and mod/mechanic names, even when the user prompts in Russian, unless asked to preserve Russian verbatim.
- Prefer `edit <id> --append '<note>'` over `--text` when adding links, clarifications, or extra context to an existing entry.
- Place new entries in `bugfixes`, `new-features`, `recipe-design`, `questbook-docs`, or `endgame-expansion` under Recent tasks unless the user specifies a Long-Term, `mods`, `unable-to`, `todo-e2ee-v2-0`, or `challenges-ideas` section.
- For `mods`, place `🟠 Do not update` pins near the top and `🟢 Add` candidates below them using `--after <last-orange-id>` or `--bottom`.
- Stop and ask the user if `search` returns multiple plausible targets, if `sections` resolution is ambiguous, or if `add` warns about a near-duplicate that might actually be the same task.
