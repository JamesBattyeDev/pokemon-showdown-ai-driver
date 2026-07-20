# pokemon-ai

A fun, hands-off way to **test how good a given model is at playing Pokémon** against real people.
Point it at a model, give it a **markdown memory**, and let it play **Pokémon Showdown OU against
real humans** on the live ladder. It will build its own teams, make its own in-battle decisions, and
write down what it learns after every game so it (hopefully) gets better over time. The running
**win/loss record** in `memory/games/record.md` is the scoreboard.

Want to compare models? Point `CLAUDE_MODEL` at a different one, start from this clean/empty memory,
ladder a batch of games, and read off the win rate. (See `harness/.env.example`.)

You **spectate** by opening the battle link it prints, live on play.pokemonshowdown.com.

> This repo ships with an **empty match history** so every model
> starts from the same blank slate. The seeded knowledge (type chart, mechanics, threat notes) and a
> starter team are included. The win/loss record, game logs, and distilled lessons fill in as you play.

## Layout

```
pokemon-ai/
├── pokemon-showdown/          # smogon/pokemon-showdown — REFERENCE ONLY, clone yourself (see Setup)
├── pokemon-showdown-client/   # smogon/pokemon-showdown-client — REFERENCE ONLY, clone yourself
├── memory/                    # the AI's markdown brain (seeded knowledge + game logs it writes)
└── harness/                   # our code (TypeScript): connects Claude to Showdown, manages memory
```

The two `pokemon-showdown*` repos are **not committed** to this repo and are **not run** — they're
cloned locally as a reference. The harness imports Showdown's own type/Pokédex data and team-packing
utility from `pokemon-showdown/sim/` at runtime, so you must clone them before playing (see
**Setup**). The bot connects to the **real** public server.

## Setup

```bash
# 1. From the repo root, clone the two upstream Showdown repos (reference + runtime data).
#    They are gitignored and managed separately.
git clone https://github.com/smogon/pokemon-showdown.git
git clone https://github.com/smogon/pokemon-showdown-client.git
(cd pokemon-showdown && npm install)   # needed so the harness can import sim/ TypeScript

# 2. Install the harness and configure your keys (see "Running it" below).
npm run setup
```

## How it works

1. The **harness** logs one account into the live server (`wss://sim3.psim.us`).
2. It **builds a team** with Claude using its memory, packs it, and **searches the `gen9ou` ladder**.
3. The server pairs it with a **human**. Each turn, the harness renders the battle state and asks
   **Claude** for a move; it plays out the whole game.
4. After the game it writes a **game log** to `memory/games/` and appends any general **lesson** to
   `memory/strategy/lessons.md`, so future teams and plays draw on experience.
5. It prints `Spectate: https://play.pokemonshowdown.com/battle-…` — open that to **watch live**.

## Memory model (Obsidian LLM-wiki)

`memory/` is a linked markdown vault (see [obsidian-wiki](https://github.com/ar9av/obsidian-wiki)),
readable by both humans (in Obsidian) and Claude. Every page has frontmatter + `[[wikilinks]]`.

- `memory/knowledge/` — seeded facts: type chart, mechanics, glossary, metagame, per-Pokémon threat notes.
- `memory/strategy/` — evolving playbooks + two learning channels: `lessons.md` (team structure,
  feeds teambuilding) and `tactics.md` (in-battle, feeds per-turn decisions).
- `memory/teams/` — teams it built/uses (Showdown export format).
- `memory/games/` — one log per battle, plus `_ledger.md` (compact recall index of opponents +
  tactics faced). Start at `memory/Home.md`.

**The learning loop:** after each game Claude distills a team lesson, a tactic lesson, and a
one-line "key tactic" for the ledger. Next time those Pokémon appear (from team preview onward),
the harness recalls the matching past games so the AI can anticipate and counter what beat it before.

## Running it

First do the one-time **Setup** above (clone the Showdown repos + `npm run setup`). See
[`harness/README.md`](harness/README.md) for detail. Then, from the repo root:

```bash
cp harness/.env.example harness/.env   # then fill in ANTHROPIC_API_KEY, a registered
                                       # Showdown username/password, and CLAUDE_MODEL
npm run play                  # play one ladder game; prints & auto-opens a spectate link
npm run play:3                # play three
npm run play:loop             # keep laddering until you Ctrl-C
```

Pick the model you want to evaluate with `CLAUDE_MODEL` in `harness/.env`. A starter team is pinned
via `TEAM_FILE`; blank it out to have the model build a fresh team from memory each run.

> ⚠️ It plays on the public ladder as your account. Follow Showdown's rules, don't impersonate a
> human, and don't abuse the ladder.
