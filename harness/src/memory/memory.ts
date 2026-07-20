import { readFile, writeFile, readdir, appendFile } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';

/**
 * Reads and writes the markdown memory vault (../memory).
 *
 * The vault is an Obsidian-style LLM-wiki. This module gives the AI its "working context"
 * (the pages relevant to a decision) and persists what it learns (game logs, lessons).
 * See memory/conventions.md for the schema.
 */
export class Memory {
  constructor(private readonly dir: string) {}

  private path(...parts: string[]): string {
    return join(this.dir, ...parts);
  }

  private async read(rel: string): Promise<string> {
    return readFile(this.path(rel), 'utf8');
  }

  private async safeRead(rel: string): Promise<string> {
    try {
      return await this.read(rel);
    } catch {
      return '';
    }
  }

  /** Context bundle for building a team: principles + metagame + lessons + all threat pages. */
  async teambuildingContext(): Promise<string> {
    const [principles, metagame, glossary, typeChart, lessons, threats] = await Promise.all([
      this.safeRead('strategy/teambuilding-principles.md'),
      this.safeRead('knowledge/gen9-ou-metagame.md'),
      this.safeRead('knowledge/competitive-glossary.md'),
      this.safeRead('knowledge/type-chart.md'),
      this.safeRead('strategy/lessons.md'),
      this.allThreats(),
    ]);
    const tactics = await this.safeRead('strategy/tactics.md');
    return section('TEAMBUILDING PRINCIPLES', principles)
      + section('METAGAME', metagame)
      + section('GLOSSARY', glossary)
      + section('TYPE CHART', typeChart)
      + section('TEAM-STRUCTURE LESSONS LEARNED', lessons)
      + section('TACTICS SEEN IN PAST GAMES (build to counter these)', tactics)
      + section('THREAT NOTES', threats);
  }

  /**
   * Context bundle for an in-battle decision. Includes both learning channels (tactics + team
   * lessons), the type chart/mechanics, threat notes for the opponent's revealed Pokémon, and —
   * crucially — recalled past games featuring any of those Pokémon so previously-seen tactics can
   * be anticipated and countered.
   */
  async battleContext(opponentIds: string[]): Promise<string> {
    const [heuristics, tactics, lessons, typeChart, mechanics] = await Promise.all([
      this.safeRead('strategy/in-battle-heuristics.md'),
      this.safeRead('strategy/tactics.md'),
      this.safeRead('strategy/lessons.md'),
      this.safeRead('knowledge/type-chart.md'),
      this.safeRead('knowledge/battle-mechanics.md'),
    ]);
    const threatPages = await Promise.all(
      opponentIds.map(async (id) => {
        const body = await this.safeRead(`knowledge/threats/${id}.md`);
        return body ? section(`THREAT: ${id}`, body) : '';
      }),
    );
    const recalled = await this.recallGames(opponentIds);
    return section('IN-BATTLE HEURISTICS', heuristics)
      + section('LEARNED TACTICS', tactics)
      + section('TEAM-STRUCTURE LESSONS', lessons)
      + section('TYPE CHART', typeChart)
      + section('MECHANICS', mechanics)
      + threatPages.join('')
      + section('RELEVANT PAST GAMES vs these Pokémon (recall)', recalled);
  }

  /** Scan the game ledger for past games featuring any of the given opponent Pokémon ids. */
  async recallGames(opponentIds: string[]): Promise<string> {
    if (!opponentIds.length) return '';
    const ledger = await this.safeRead('games/_ledger.md');
    if (!ledger) return '';
    const wanted = new Set(opponentIds);
    const hits = ledger
      .split('\n')
      .filter((l) => l.trimStart().startsWith('- '))
      .filter((l) => {
        const m = /vs:\s*([a-z0-9,]+)/i.exec(l);
        return m ? m[1].split(',').some((id) => wanted.has(id)) : false;
      });
    return hits.slice(-15).join('\n');
  }

  private async allThreats(): Promise<string> {
    let out = '';
    try {
      const files = await readdir(this.path('knowledge', 'threats'));
      for (const f of files) {
        if (!f.endsWith('.md') || f.startsWith('_') || f === 'threat-template.md') continue;
        out += section(f.replace('.md', ''), await this.safeRead(`knowledge/threats/${f}`));
      }
    } catch {
      /* dir may not exist yet */
    }
    return out;
  }

  /** Persist a built team as a Showdown paste + notes. Returns the file slug. */
  async saveTeam(slug: string, markdown: string): Promise<string> {
    const name = `${today()}-${slug}.md`;
    await writeFile(this.path('teams', name), markdown, 'utf8');
    return name;
  }

  /** Persist a game log. */
  async saveGameLog(battleId: string, markdown: string): Promise<string> {
    const name = `${today()}-${sanitize(battleId)}.md`;
    await writeFile(this.path('games', name), markdown, 'utf8');
    return name;
  }

  /** Append a team-structure lesson (feeds future teambuilding). */
  async appendTeamLesson(lesson: string, gameLink: string): Promise<void> {
    await this.appendBullet('strategy/lessons.md', lesson, gameLink);
  }

  /** Append an in-battle tactical lesson (feeds future in-battle decisions). */
  async appendTacticLesson(lesson: string, gameLink: string): Promise<void> {
    await this.appendBullet('strategy/tactics.md', lesson, gameLink);
  }

  private async appendBullet(rel: string, text: string, gameLink: string): Promise<void> {
    const bullet = `\n- ${today()} — ${text} (from [[${gameLink.replace('.md', '')}]])`;
    await appendFile(this.path(rel), bullet, 'utf8');
  }

  /** Append one compact recall line to the game ledger. */
  async appendLedger(result: string, opponentIds: string[], keyTactic: string, gameLink: string): Promise<void> {
    const vs = opponentIds.join(',') || 'unknown';
    const tactic = keyTactic && keyTactic.toLowerCase() !== 'none' ? keyTactic : '—';
    const line = `\n- ${today()} | ${result} | vs: ${vs} | tactic: ${tactic} | [[${gameLink.replace('.md', '')}]]`;
    await appendFile(this.path('games', '_ledger.md'), line, 'utf8');
  }

  /**
   * Append a game to the human-reviewable scoreboard (games/record.md) and update the running
   * W–L–T tally at the top. Recomputes the tally from the file so it survives process restarts.
   */
  async recordGame(e: {
    date: string;
    result: string;
    opponentIds: string[];
    keyTactic: string;
    teamSlug: string;
    logFile: string;
  }): Promise<{ w: number; l: number; t: number; n: number }> {
    const rel = 'games/record.md';
    let text = (await this.safeRead(rel)) || RECORD_TEMPLATE;

    const n = (text.match(/^\| \d+ \|/gm)?.length ?? 0) + 1;
    const w = (text.match(/✅ WIN/g)?.length ?? 0) + (e.result === 'WIN' ? 1 : 0);
    const l = (text.match(/❌ LOSS/g)?.length ?? 0) + (e.result === 'LOSS' ? 1 : 0);
    const t = (text.match(/➖ TIE/g)?.length ?? 0) + (e.result === 'TIE' ? 1 : 0);

    const emoji = e.result === 'WIN' ? '✅ WIN' : e.result === 'LOSS' ? '❌ LOSS' : '➖ TIE';
    const oppo = e.opponentIds.join(', ') || 'unknown';
    const tactic = e.keyTactic && e.keyTactic.toLowerCase() !== 'none' ? e.keyTactic : '—';
    const row = `| ${n} | ${e.date} | ${emoji} | ${oppo} | ${tactic} | ${e.teamSlug} | [[games/${e.logFile.replace('.md', '')}]] |`;

    const pct = Math.round((w / n) * 100);
    const tally = `**Record: ${w}W – ${l}L${t ? ` – ${t}T` : ''} — ${pct}% win rate over ${n} game${n === 1 ? '' : 's'}.**`;
    text = text.replace(/^\*\*Record:.*$/m, tally).trimEnd() + '\n' + row + '\n';

    await writeFile(this.pathAbs(rel), text, 'utf8');
    return { w, l, t, n };
  }

  /**
   * Append a durable "gotcha" about a specific Pokémon to its threat page under a
   * "## Learned from games" section — the kind of fact the AI keeps forgetting (immunities,
   * abilities like Levitate, surprise sets). The page is already loaded into battle context when
   * that Pokémon is faced, so the note resurfaces next time. Auto-creates an accurate page (typing,
   * abilities, immunities from `meta`) if none exists. Skips exact-duplicate notes.
   */
  async appendPokemonNote(
    id: string,
    note: string,
    gameLink: string,
    meta?: { name: string; types: string[]; abilities: string[]; immuneTo: string[] },
  ): Promise<'created' | 'appended' | 'duplicate'> {
    const rel = `knowledge/threats/${id}.md`;
    let text = await this.safeRead(rel);
    let created = false;

    if (!text) {
      const name = meta?.name ?? id;
      const typing = meta ? `${meta.types.join('/')}` : 'unknown';
      const abilities = meta?.abilities.join(', ') ?? 'unknown';
      const immune = meta?.immuneTo.length ? meta.immuneTo.join(', ') : 'nothing notable';
      text = `---
summary: Scouting notes for ${name}, grown from games. Typing/abilities from the Showdown Dex.
tags: [knowledge/pokemon, gen9, ou]
provenance: game-log
updated: ${today()}
---

# ${name} (\`${id}\`)

- **Typing:** ${typing} → cross-check [[type-chart]]
- **Ability(ies):** ${abilities}
- **Immune to:** ${immune}

## Learned from games
`;
      created = true;
    }

    // Dedup on the note text.
    if (text.includes(note.trim())) return 'duplicate';

    if (!/^##\s+Learned from games\s*$/m.test(text)) {
      text = `${text.trimEnd()}\n\n## Learned from games\n`;
    }
    const bullet = `- ${today()} — ${note.trim()} (from [[${gameLink.replace('.md', '')}]])\n`;
    // Insert the bullet right under the "## Learned from games" heading.
    text = text.replace(/(^##\s+Learned from games\s*\n)/m, `$1${bullet}`);

    await writeFile(this.pathAbs(rel), text, 'utf8');
    return created ? 'created' : 'appended';
  }

  /** Read a saved team page and extract its Showdown paste (the fenced code block). */
  async loadTeamPaste(relPath: string): Promise<{ markdown: string; exportText: string }> {
    const markdown = await readFile(this.pathAbs(relPath), 'utf8');
    const code = /```[a-zA-Z]*\n([\s\S]*?)```/.exec(markdown);
    const exportText = (code?.[1] ?? markdown).trim();
    return { markdown, exportText };
  }

  /** Resolve a path that may be absolute or relative to the vault dir. */
  private pathAbs(p: string): string {
    return isAbsolute(p) ? p : join(this.dir, p);
  }
}

const RECORD_TEMPLATE = `---
summary: Human-reviewable scoreboard of every game — running W/L record and one row per battle.
tags: [meta/moc, record/game, gen9, ou]
provenance: game-log
updated: ${new Date().toISOString().slice(0, 10)}
---

# Game record

**Record: 0W – 0L — 0% win rate over 0 games.**

| # | Date | Result | Opponent team | Key tactic faced | Team used | Log |
| --- | --- | --- | --- | --- | --- | --- |
`;

function section(title: string, body: string): string {
  if (!body.trim()) return '';
  return `\n\n===== ${title} =====\n${body.trim()}\n`;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function sanitize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9-]/g, '-');
}
