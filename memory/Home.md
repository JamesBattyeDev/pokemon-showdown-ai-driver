---
summary: Map-of-content root for the AI's Pokémon memory vault. Start here.
tags: [meta/moc]
provenance: seeded
updated: 2026-07-16
---

# 🧠 pokemon-ai memory

This is the AI's brain: an [Obsidian](https://obsidian.md)-style linked wiki following the
[LLM-wiki pattern](https://github.com/ar9av/obsidian-wiki). Every page is plain markdown with
frontmatter and `[[wikilinks]]`. The harness reads relevant pages before acting and writes new
pages (game logs, lessons) after acting.

Read [[conventions]] before editing anything.

## Knowledge (seeded, slow-changing)
- [[type-chart]] — offensive/defensive type effectiveness
- [[battle-mechanics]] — turn order, stats, status, hazards, weather, terrain
- [[competitive-glossary]] — terms: setup sweeper, pivot, wallbreaker, etc.
- [[gen9-ou-metagame]] — the format we play, playstyles, tiers
- [[threats/_index|Threat list]] — per-Pokémon scouting notes

## Strategy (AI-maintained, fast-changing)
- [[teambuilding-principles]] — how to construct a team
- [[in-battle-heuristics]] — how to decide a move each turn
- [[lessons]] — **team-structure** lessons ← feeds teambuilding, updated after matches
- [[tactics]] — **in-battle** lessons ← feeds per-turn decisions, updated after matches

## Records
- [[games/record|📊 Game record]] — **scoreboard: running W/L and one row per game** ← review here
- [[teams/_index|Teams]] — teams built, in Showdown export format
- [[games/_index|Games]] — one log per battle played
- [[games/_ledger|Game ledger]] — one recall line per game (opponent team + key tactic) used to
  surface past games against the Pokémon currently being faced

## How a match flows
1. Read [[teambuilding-principles]] + [[lessons]] + [[gen9-ou-metagame]] → build a team → save under [[teams/_index|teams]].
2. Each turn: read battle state + [[in-battle-heuristics]] + relevant [[threats/_index|threat notes]] → pick a move.
3. After the game: write a [[games/_index|game log]] and append any new insight to [[lessons]].
