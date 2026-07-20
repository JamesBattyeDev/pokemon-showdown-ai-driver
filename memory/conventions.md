---
summary: Rules for how the AI reads and writes this memory vault. Non-negotiable schema.
tags: [meta/convention]
provenance: seeded
updated: 2026-07-16
---

# Conventions

This vault is the AI's long-term memory. Consistency is what makes it queryable, so follow these
rules exactly.

## File & folder layout
- `knowledge/` — durable Pokémon facts. Rarely edited once seeded. Corrections welcome; churn is not.
- `knowledge/threats/` — one page per notable Pokémon, filename = its Showdown id (lowercase, no
  spaces/hyphens/punctuation, e.g. `greattusk.md`, `ironvaliant.md`, `landorustherian.md`).
- `strategy/` — evolving playbooks the AI maintains ([[teambuilding-principles]], [[in-battle-heuristics]], [[lessons]]).
- `teams/` — one page per team, filename `YYYY-MM-DD-slug.md`.
- `games/` — one page per battle, filename `YYYY-MM-DD-<battle-id>.md`.
- `_index.md` in a folder is that folder's map-of-content.

## Frontmatter (every page)
```yaml
---
summary: One or two sentences. This is what shows up when the page is linked/searched.
tags: [taxonomy/tags, from, _meta-taxonomy]
provenance: seeded | game-log | ai-note   # where the content came from
updated: YYYY-MM-DD
---
```

## Linking
- Link liberally with `[[page-id]]` or `[[page-id|display text]]`. A link to a page that doesn't
  exist yet is fine — it marks a page worth writing later.
- Every threat page should link the [[type-chart]] entries or archetypes it interacts with.
- Game logs must link the [[teams/_index|team]] used and any [[threats/_index|threats]] faced.

## Writing rules
- One idea per page. Keep pages short and composable rather than long and monolithic.
- Prefer updating an existing page over creating a near-duplicate. Search first.
- Knowledge = facts (type charts, base stats). Strategy = opinions the AI is willing to revise.
- When a game teaches something general, append a dated bullet to [[lessons]] — don't bury it in a
  single game log.

See [[taxonomy]] for the controlled tag vocabulary.
