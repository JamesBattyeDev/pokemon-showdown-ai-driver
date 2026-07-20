---
summary: How the AI should construct an OU team. Revisable playbook, updated from game results.
tags: [strategy/teambuilding, gen9, ou]
provenance: seeded
updated: 2026-07-16
---

# Teambuilding principles

A working checklist. Start from a [[gen9-ou-metagame#Standard team skeleton|skeleton]] and adjust.

## Process
1. **Pick a wincon first.** Choose 1–2 Pokémon you plan to win with (a setup sweeper or wallbreaker). Build support around them.
2. **Cover the roles.** Ensure the team has: hazard control (setter + remover or Boots), a pivot, speed control, a special wall, a physical wall.
3. **Check the type spread.** Lay out offensive + defensive types. Avoid **stacking a shared weakness** across 3+ mons (classic loss: everyone weak to Ground, or no answer to a strong Fairy).
4. **Answer the top threats.** For each entry in [[threats/_index]], ask "what switches into this?" If nothing does, adjust.
5. **Speed check.** Know which common mons you outspeed / lose to. Add a Choice Scarf or priority if you're slow.
6. **Plan Tera per mon.** Decide each Pokémon's Tera type and whether it's offensive (new STAB) or defensive (drop a weakness).

## Heuristics
- **Two of every job is safer than one of six jobs.** Redundancy in hazard removal and speed control wins long games.
- **Offensive synergy > raw stats.** Pairs that break each other's checks (e.g. lure the wall that stops your sweeper).
- **Every team wants a way to punish switches** (hazards + a pivot) — that's how chip accumulates.
- **Don't overload Tera.** Only one mon can Tera per game; build so you're not depending on two of them needing it.
- **Respect the validator.** Export in Showdown format and let the `gen9ou` validator confirm legality before playing.

## Output format
Save teams to [[teams/_index|teams/]] in **Showdown export format** (the paste you can import
directly). Include a short note on the gameplan and each mon's Tera plan.

Updated by: [[lessons]] after games reveal weaknesses.
