# harness

The TypeScript program that connects **Claude** to the **live Pokémon Showdown** server and to the
**markdown memory** in `../memory`. Runs locally with `tsx` (no build step).

## Setup

0. **Clone the upstream Showdown repos** (once, into the repo root — they're gitignored and not
   shipped with this repo). The harness imports Showdown's Pokédex data and team-packing utility
   from `../pokemon-showdown/sim/` at runtime, so it won't run without them:
   ```bash
   cd ..                                                        # repo root
   git clone https://github.com/smogon/pokemon-showdown.git
   git clone https://github.com/smogon/pokemon-showdown-client.git
   (cd pokemon-showdown && npm install)
   cd harness
   ```
1. **Register a Showdown account** at <https://play.pokemonshowdown.com> (pick a name, set a
   password). This is the account the bot plays as.
2. Configure env:
   ```bash
   cp .env.example .env
   ```
   Fill in:
   - `ANTHROPIC_API_KEY` — your Anthropic key.
   - `CLAUDE_MODEL` — the model you want to evaluate (e.g. `claude-opus-4-8`).
   - `SHOWDOWN_USERNAME` / `SHOWDOWN_PASSWORD` — the registered account above.
   - `MAX_GAMES` — how many ladder games per run (`0` = forever).
3. Install deps:
   ```bash
   npm install
   ```

## Run

From the repo root (preferred):

```bash
npm run play          # play MAX_GAMES ladder games (default 1), then exit
npm run play:3        # play 3 games
npm run play:loop     # keep laddering forever (Ctrl-C to stop)
```

Or from inside `harness/`:

```bash
npm run play          # same as npm start
npm run play:loop
npm run typecheck
```

Each game: pick/build a team → log in → search the `gen9ou` ladder → play with Claude → print a
**spectate URL** (and auto-open it unless `OPEN_BROWSER=0`) → on finish, write the game log, ledger
line, and any lessons back to memory.

### Starter team vs. built team
- If `TEAM_FILE` is set (it points at a team page in the vault), the harness uses that fixed team.
  If the validator rejects it, Claude repairs it automatically.
- If `TEAM_FILE` is blank, Claude builds a fresh team from memory every run.

## Architecture

```
src/
├── index.ts              # orchestrator: login → build team → ladder → play → reflect
├── config.ts             # env config + spectate URL helper
├── ai/claude.ts          # Anthropic wrapper: buildTeam / chooseAction / reflect
├── memory/memory.ts      # reads the vault into context; writes teams, game logs, lessons
├── teambuilder.ts        # asks Claude for a team, extracts the Showdown paste
├── showdown/
│   ├── client.ts         # WebSocket + challstr/assertion login + line routing
│   └── teams.ts          # packs an export paste using Showdown's own Teams util (from the ref repo)
└── battle/battle.ts      # one battle: parse |request|, render state, ask Claude, /choose
```

## How the pieces connect to memory (the learning loop)

Two learning channels, plus recall of past games:

- **Before a team:** `Memory.teambuildingContext()` bundles principles + metagame + type chart +
  all threat notes + **team-structure lessons** (`strategy/lessons.md`) + **tactics seen** so it
  builds to counter them.
- **At team preview:** all six opponent Pokémon are revealed. `Memory.battleContext(opponentIds)`
  pulls their threat pages **and recalls past games against them** from `games/_ledger.md`; Claude
  picks the lead with that context.
- **Each turn:** the same battle context (heuristics + **learned tactics** + type chart + threat
  notes + recalled past games) informs the move. On top, the opponent's **active Pokémon** gets a
  live `OPPONENT ACTIVE: … IMMUNE TO: …` card (typing, abilities, and computed immunities — incl.
  ability immunities like Levitate / Water Absorb / Good as Gold, from Showdown's real Dex), and the
  prompt enforces an immunity/type check — so it stops clicking Ground into a Levitator.
- **After a game:** Claude writes a templated game log and emits `TEAM_LESSON`, `TACTIC_LESSON`,
  `KEY_TACTIC`, `OPPONENTS`. The harness then:
  - appends the team lesson → `strategy/lessons.md` (feeds future teambuilding),
  - appends the tactic lesson → `strategy/tactics.md` (feeds future in-battle decisions),
  - appends a recall line → `games/_ledger.md` (opponent team + key tactic + result + link),
  - appends per-Pokémon `POKEMON_NOTES` (immunities, abilities, surprise sets) → each opponent's
    `knowledge/threats/<id>.md` under "## Learned from games" (auto-creating an accurate page from
    the Dex if none exists) — so scouting notes on each Pokémon **grow every time you face it**,
  - updates the scoreboard → `games/record.md` (running W/L + one row per game).

So a tactic seen once is recalled the next time those Pokémon appear, and repeated mistakes get
distilled into lessons that shape both teambuilding and play.

## Known seams to verify on first live run

- **Login:** `client.ts` uses `act=login` with your password against the public login server. If
  the name is unregistered it will fail — register it first.
- **Team packing:** `showdown/teams.ts` imports `../../pokemon-showdown/sim/teams.ts` via `tsx`.
  If that import fails, run `npm install` (and optionally `npm run build`) inside `../pokemon-showdown`.
- **Team preview / move parsing:** `battle.ts` is a lean first pass — it trusts the server's
  `|request|` for legal actions and has a safe fallback so it never times out, but the state
  rendering and lead selection are the first things to enrich.

## Etiquette / rules

This plays on the public ladder as your account. Respect [Showdown's rules](https://www.smogon.com/forums/threads/pok%C3%A9mon-showdown-rules.3611373/):
don't impersonate a human, don't abuse the ladder, and be prepared to stop if asked.
