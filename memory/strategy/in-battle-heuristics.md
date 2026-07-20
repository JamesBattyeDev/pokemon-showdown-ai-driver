---
summary: How the AI should choose a move each turn. Revisable playbook.
tags: [strategy/battle, gen9, ou]
provenance: seeded
updated: 2026-07-16
---

# In-battle heuristics

## Each turn, ask in order
1. **What can KO me this turn, and how fast am I?** Identify the biggest threat on the field and whether you move first.
2. **Do I win the 1v1?** If yes and no better play exists, click the strongest safe move.
3. **If I lose it, what's my out?** Switch to a check, or use a move that flips the exchange (status, priority, pivot).
4. **Am I gaining or losing momentum?** Prefer plays that force the opponent to react (pivots, threats of setup).
5. **Is this the turn to Tera?** Only Tera when it changes the outcome — to survive a KO, to break a wall, or to secure a sweep. Never waste it early on reflex.

## Reads & risk
- **Prediction is a tool, not a default.** Make the "safe" play unless a read meaningfully improves your position and the downside is survivable.
- **Don't get greedy with setup.** Boost when you're reasonably safe and have removed the revenge killers, not into an unknown.
- **Preserve your wincon.** Don't trade your win condition for a non-threat; sack chip fodder instead.
- **Track hazards & Tera.** Remember whose Tera is still available and which hazards are up on each side — these decide endgames.
- **Count.** Before committing to a sweep, verify your sweeper outspeeds/OHKOs the remaining team (or gets there with chip).

## Common mistakes to avoid (seed; grow from [[lessons]])
- Switching a mon into a move it's 2×/4× weak to without a plan.
- Using up Tera defensively when you needed it to win the game later.
- Leaving Stealth Rock up against a Boots-less team you could grind down.
- Setting up in front of a faster foe that can revenge kill after one boost.

Related: [[teambuilding-principles]], [[threats/_index]], [[battle-mechanics]].
