import Anthropic from '@anthropic-ai/sdk';

export interface GameMeta {
  battleId: string;
  date: string;
  format: string;
  teamSlug: string;
  teamFile: string;
  result: string;
  replayUrl: string;
}

/**
 * Thin wrapper around the Anthropic API for the two things the AI does:
 * building a team and choosing a move. Both take assembled memory context + a task prompt
 * and return text; callers parse the structured part out.
 */
export class ClaudeEngine {
  private client: Anthropic;

  constructor(apiKey: string, private readonly model: string) {
    this.client = new Anthropic({ apiKey });
  }

  /**
   * One completion, structured for prompt caching. The `system` prompt (static per task type)
   * and `context` (the large memory block, reused across every call in a battle) form a stable
   * prefix that we mark with a cache breakpoint, so subsequent calls read it back at ~10% of the
   * input price instead of re-sending it. `task` is the small per-call suffix (battle state, the
   * incoming request) and stays uncached after the breakpoint.
   */
  private async complete(
    system: string,
    context: string,
    task: string,
    maxTokens = 4096,
  ): Promise<string> {
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: maxTokens,
      // Static system prompt: cache it so it is reused even if the memory block changes.
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [
        {
          role: 'user',
          content: [
            // Breakpoint at the end of the reusable memory prefix (system + context are cached).
            { type: 'text', text: context, cache_control: { type: 'ephemeral' } },
            // Per-call suffix — not part of the cached prefix.
            { type: 'text', text: task },
          ],
        },
      ],
    });
    this.logCacheUsage(res.usage);
    return res.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
  }

  /** Compact one-line report of how the request hit the prompt cache. */
  private logCacheUsage(usage: Anthropic.Messages.Usage): void {
    const read = usage.cache_read_input_tokens ?? 0;
    const written = usage.cache_creation_input_tokens ?? 0;
    const fresh = usage.input_tokens;
    const cached = read + written;
    const hitRate = cached > 0 ? Math.round((read / cached) * 100) : 0;
    console.log(
      `   🧠 cache: ${read} read / ${written} written / ${fresh} uncached (${hitRate}% hit)`,
    );
  }

  /**
   * Build an OU team. Returns raw model text; the caller extracts the Showdown paste
   * (fenced code block) and notes.
   */
  async buildTeam(memoryContext: string, format: string, feedback?: string): Promise<string> {
    const system = [
      'You are a competitive Pokémon player building a team for Pokémon Showdown.',
      'You have a markdown memory of knowledge, strategy, and past games, provided below.',
      'Build a legal, coherent 6-Pokémon team for the given format.',
      'The server validator is the ground truth for legality — avoid Uber/banned Pokémon and',
      'illegal move/item/ability combinations. If validator feedback is provided, FIX exactly those',
      'problems (e.g. replace a banned Pokémon) while keeping the rest of the team coherent.',
      'Output MUST contain exactly one fenced code block with the team in Showdown export format',
      '(importable directly into the teambuilder). Before the code block, briefly state the gameplan,',
      'each mon\'s role, and its Tera plan.',
    ].join(' ');
    const feedbackBlock = feedback
      ? `\n\n# VALIDATOR REJECTED THE PREVIOUS TEAM — fix these and rebuild:\n${feedback}`
      : '';
    const context = `# MEMORY\n${memoryContext}`;
    const task = `FORMAT: ${format}${feedbackBlock}\n\n# TASK\nBuild the team now.`;
    return this.complete(system, context, task, 4096);
  }

  /**
   * Choose a move/switch. `battleState` is a human-readable rendering of the request +
   * revealed information. Returns raw text; the caller extracts the DECISION line.
   */
  async chooseAction(memoryContext: string, battleState: string): Promise<string> {
    const system = [
      'You are playing a Pokémon Showdown singles battle. Use the memory and heuristics provided.',
      'The memory includes LEARNED TACTICS and RELEVANT PAST GAMES against these Pokémon — actively',
      'use them: if you have seen this opponent\'s plan before, anticipate and counter it.',
      'IMMUNITY/TYPE CHECK (do this before every attack): the OPPONENT ACTIVE line lists what the',
      'foe is IMMUNE TO. Never pick an attacking move of a type the foe is immune to (Ground vs',
      'Flying/Levitate/Air Balloon, Electric vs Ground, status vs Good as Gold, etc.). Verify STAB',
      'and coverage effectiveness against the foe\'s typing first.',
      'Think briefly, then end your reply with a single line of the exact form:',
      'DECISION: <one of> move <slot|name> [tera] | switch <slot|name>',
      'Only choose from the legal options listed in the battle state. Prefer the safest strong play.',
    ].join(' ');
    const context = `# MEMORY\n${memoryContext}`;
    const task = `# BATTLE STATE\n${battleState}\n\n# TASK\nChoose your action.`;
    return this.complete(system, context, task, 1536);
  }

  /**
   * Team-preview lead selection. `previewState` lists our team and the opponent's revealed six.
   * Returns raw text; caller extracts the LEAD order line.
   */
  async chooseLead(memoryContext: string, previewState: string): Promise<string> {
    const system = [
      'This is Pokémon Showdown team preview. Choose your lead ordering. Use the memory, especially',
      'RELEVANT PAST GAMES and LEARNED TACTICS against the opponent\'s revealed Pokémon.',
      'Briefly justify, then end with a single line of the exact form:',
      'LEAD: <ordering of your 6 slots, e.g. 231456> — the first digit is your lead.',
    ].join(' ');
    const context = `# MEMORY\n${memoryContext}`;
    const task = `# TEAM PREVIEW\n${previewState}\n\n# TASK\nChoose your lead order.`;
    return this.complete(system, context, task, 768);
  }

  /** Reflect on a finished game and produce a game log + a one-line generalizable lesson. */
  async reflect(memoryContext: string, gameSummary: string, meta: GameMeta): Promise<string> {
    const system = [
      'You just finished a Pokémon Showdown battle. Write a game-log markdown page for an',
      'Obsidian-style memory vault. It MUST start with YAML frontmatter exactly like:',
      '---\\nsummary: <1-2 sentences>\\ntags: [record/game, gen9, ou]\\nprovenance: game-log\\nupdated: <date>\\n---',
      'Then a "# Game: <battle-id>" heading and these sections: metadata bullets (Date, Format,',
      'Team used as a [[wikilink]], Opponent, Result, Replay), "## Opponent team", "## What happened",',
      '"## What worked / what didn\'t", "## Takeaways". Use [[wikilinks]] for the team and for any',
      'notable Pokémon you have threat notes on (link by lowercase Showdown id, e.g. [[kingambit]]).',
      'Base everything ONLY on the battle log provided — do not invent turns. Finish with these',
      'four lines (each on its own line):',
      'TEAM_LESSON: <one generalizable lesson about TEAM STRUCTURE/building, or none>',
      'TACTIC_LESSON: <one generalizable lesson about IN-BATTLE TACTICS/decisions, or none>',
      'KEY_TACTIC: <the opponent\'s most notable tactic/plan and how to beat it next time, or none>',
      'OPPONENTS: <comma-separated lowercase Showdown ids of the opponent\'s team>',
      'Then, if the game revealed durable facts about specific opposing Pokémon that a good player',
      'should NOT forget next time — especially TYPE MATCHUPS, IMMUNITIES, and ABILITIES (e.g.',
      'Levitate / Air Balloon Ground-immunity, Flash Fire, Water Absorb, Good as Gold, Sap Sipper,',
      'Volt Absorb), or a surprising set/item/Tera — add a final block:',
      'POKEMON_NOTES:',
      '- <showdownid>: <one concise durable gotcha>',
      '(one bullet per Pokémon; omit the block entirely if nothing durable was learned). Prioritise',
      'the mistakes that cost tempo this game, like attacking into an immunity.',
    ].join(' ');
    const metaBlock = [
      `battle-id: ${meta.battleId}`,
      `date: ${meta.date}`,
      `format: ${meta.format}`,
      `team: ${meta.teamSlug} (link as [[teams/${meta.teamFile.replace('.md', '')}]])`,
      `result: ${meta.result}`,
      `replay: ${meta.replayUrl}`,
    ].join('\n');
    const context = `# MEMORY\n${memoryContext}`;
    const task = `# MATCH META\n${metaBlock}\n\n# BATTLE LOG\n${gameSummary}\n\n# TASK\nWrite the log page and lesson.`;
    return this.complete(system, context, task, 2048);
  }
}
